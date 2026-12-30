'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { initDb, getDb, saveDb, saveDbAsync, closeDb, resetDbAsync, pruneExpiredSessions, getStorageInfo } = require('./db');
const {
  hashPassword,
  verifyPassword,
  generateToken,
  hashToken,
  normalizeEmail,
  isValidEmail,
  normalizeUsername,
  isValidUsername,
  suggestUsernameFromEmail,
  checkAdminPasswordPolicy,
  parseCookies,
  buildCookie,
  verifyGoogleIdToken,
  createRateLimiter,
  getClientIp,
} = require('./auth');

const ADMIN_COOKIE = 'erika_admin_session';
const CLIENT_COOKIE = 'erika_client_session';
const ADMIN_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const CLIENT_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

const adminLoginLimiter = createRateLimiter({ maxAttempts: 8, windowMs: 15 * 60 * 1000 });
const clientLoginLimiter = createRateLimiter({ maxAttempts: 15, windowMs: 15 * 60 * 1000 });
const clientRegisterLimiter = createRateLimiter({ maxAttempts: 20, windowMs: 15 * 60 * 1000 });

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

// Session Management
function getGoogleClientId() {
  const db = getDb();
  const envId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  if (envId) return envId;
  return String(db.settings?.googleClientId || '').trim();
}

function getGoogleConfig() {
  const googleClientId = getGoogleClientId();
  return {
    googleClientId,
    googleAuthEnabled: Boolean(googleClientId),
    googleClientIdFromEnv: Boolean(String(process.env.GOOGLE_CLIENT_ID || '').trim()),
  };
}

async function createSession(role, userId = null) {
  const db = getDb();
  pruneExpiredSessions(db);
  const rawToken = generateToken();
  const ttl = role === 'admin' ? ADMIN_TOKEN_TTL_MS : CLIENT_TOKEN_TTL_MS;
  const session = {
    tokenHash: hashToken(rawToken),
    role,
    userId: role === 'client' ? userId : null,
    createdAt: Date.now(),
    expiresAt: Date.now() + ttl,
  };
  db.sessions.push(session);
  await saveDbAsync();
  return { token: rawToken, maxAgeSec: Math.floor(ttl / 1000), session };
}

function getAdminTokenFromReq(req) {
  const headerToken = req.headers['x-admin-token'];
  if (headerToken) return String(headerToken).trim();
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ') && req.headers['x-auth-scope'] === 'admin') {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[ADMIN_COOKIE]) return cookies[ADMIN_COOKIE];
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return '';
}

function getClientTokenFromReq(req) {
  const headerToken = req.headers['x-client-token'];
  if (headerToken) return String(headerToken).trim();
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ') && req.headers['x-auth-scope'] !== 'admin') {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[CLIENT_COOKIE]) return cookies[CLIENT_COOKIE];
  return '';
}

function findSession(rawToken, role) {
  if (!rawToken) return null;
  const db = getDb();
  const digest = hashToken(rawToken);
  const session = db.sessions.find((s) => s.tokenHash === digest && s.role === role);
  if (!session) return null;
  if (Date.now() > Number(session.expiresAt)) {
    db.sessions = db.sessions.filter((s) => s.tokenHash !== digest);
    saveDb();
    return null;
  }
  return session;
}

async function revokeToken(rawToken, role) {
  if (!rawToken) return;
  const db = getDb();
  const digest = hashToken(rawToken);
  const before = db.sessions.length;
  db.sessions = db.sessions.filter((s) => !(s.tokenHash === digest && (!role || s.role === role)));
  if (db.sessions.length !== before) await saveDbAsync();
}

function revokeOtherAdminSessions(keepTokenHash) {
  const db = getDb();
  db.sessions = db.sessions.filter((s) => s.role !== 'admin' || s.tokenHash === keepTokenHash);
}

function revokeUserSessions(userId, keepTokenHash = null) {
  const db = getDb();
  db.sessions = db.sessions.filter(
    (s) => !(s.role === 'client' && s.userId === userId && s.tokenHash !== keepTokenHash)
  );
}

function getAuthenticatedAdminSession(req) {
  const token = getAdminTokenFromReq(req);
  return findSession(token, 'admin');
}

function isAdminAuthenticated(req) {
  return Boolean(getAuthenticatedAdminSession(req));
}

function requireAdmin(req, res) {
  if (!isAdminAuthenticated(req)) {
    sendJson(res, 401, { error: 'Acceso restringido: inicia sesión como administrador.' });
    return false;
  }
  return true;
}

function getAuthenticatedUser(req) {
  const token = getClientTokenFromReq(req);
  const session = findSession(token, 'client');
  if (!session || !session.userId) return null;
  const db = getDb();
  const user = db.users.find((u) => u.id === session.userId);
  return user || null;
}

function requireClient(req, res) {
  const user = getAuthenticatedUser(req);
  if (!user) {
    sendJson(res, 401, { error: 'Inicia sesión con tu cuenta para continuar.' });
    return null;
  }
  return user;
}

// Safe DTO Projections
function publicProducts(products) {
  return products
    .filter((p) => p.active)
    .map(({ cost, ...safe }) => safe);
}

function publicSettings(settings) {
  const { googleClientId, adminPin, ...safe } = settings || {};
  const gCfg = getGoogleConfig();
  return {
    ...safe,
    googleClientId: gCfg.googleClientId,
    googleAuthEnabled: gCfg.googleAuthEnabled,
  };
}

function adminSettings(settings) {
  const { adminPin, ...safe } = settings || {};
  const gCfg = getGoogleConfig();
  return {
    ...safe,
    googleClientId: String(settings?.googleClientId || ''),
    activeGoogleClientId: gCfg.googleClientId,
    googleAuthEnabled: gCfg.googleAuthEnabled,
    googleClientIdFromEnv: gCfg.googleClientIdFromEnv,
  };
}

function safeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    authProvider: user.authProvider || (user.googleId ? 'google' : 'local'),
    hasPassword: Boolean(user.passwordHash),
    hasGoogle: Boolean(user.googleId),
    fullName: user.fullName || '',
    phone: user.phone || '',
    address: user.address || '',
    references: user.references || '',
    avatarUrl: user.avatarUrl || '',
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt || user.createdAt,
  };
}

function safeAdmin(adminAccount) {
  return {
    username: adminAccount?.username || 'admin',
    email: adminAccount?.email || '',
    usingDefaultPassword: Boolean(adminAccount?.usingDefaultPassword),
    updatedAt: adminAccount?.updatedAt || null,
  };
}

function stripSaleCosts(sale) {
  return {
    ...sale,
    items: (sale.items || []).map(({ cost, ...it }) => it),
  };
}

// Scoped SSE
const sseClients = new Set();

function sendSseFrame(client, event, payload) {
  const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  try {
    client.res.write(frame);
  } catch {
    sseClients.delete(client);
  }
}

function broadcastPublic(event, payload) {
  for (const client of sseClients) {
    sendSseFrame(client, event, payload);
  }
}

function broadcastAdmin(event, payload) {
  for (const client of sseClients) {
    if (client.role === 'admin') {
      sendSseFrame(client, event, payload);
    }
  }
}

function broadcastUser(userId, event, payload) {
  if (!userId) return;
  for (const client of sseClients) {
    if (client.role === 'client' && client.userId === userId) {
      sendSseFrame(client, event, payload);
    }
  }
}

setInterval(() => {
  for (const client of sseClients) {
    try {
      client.res.write(': ping\n\n');
    } catch {
      sseClients.delete(client);
    }
  }
}, 25000);

// Helpers
function roundMoney(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function addNotification({ audience, userId = null, orderId = null, clientPhone = '', title, message, type }) {
  const db = getDb();
  const id = `not-${db.counters.notification++}`;
  const notif = {
    id,
    audience,
    userId: audience === 'client' ? userId || null : null,
    orderId,
    clientPhone,
    title,
    message,
    type,
    read: false,
    createdAt: new Date().toISOString(),
  };
  db.notifications.unshift(notif);
  if (db.notifications.length > 250) db.notifications = db.notifications.slice(0, 250);
  if (audience === 'admin') {
    broadcastAdmin('notification', notif);
  } else if (audience === 'client' && notif.userId) {
    broadcastUser(notif.userId, 'notification', notif);
  }
  return notif;
}

function checkLowStock(product) {
  if (product.stock <= product.minStock) {
    addNotification({
      audience: 'admin',
      title: product.stock <= 0 ? `Sin stock: ${product.name}` : `Stock bajo: ${product.name}`,
      message: `Quedan ${product.stock} ${product.unit}(s) (mínimo recomendado: ${product.minStock}).`,
      type: 'low_stock',
    });
  }
}

function isSameLocalDay(isoA, isoB) {
  const a = new Date(isoA);
  const b = new Date(isoB);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function computeSummary() {
  const db = getDb();
  const todayIso = new Date().toISOString();
  const todaySales = db.sales.filter((s) => isSameLocalDay(s.createdAt, todayIso));
  const todayPurchases = db.purchases.filter((p) => isSameLocalDay(p.createdAt, todayIso));

  const cashSales = roundMoney(
    todaySales.filter((s) => s.paymentMethod === 'efectivo').reduce((sum, s) => sum + s.total, 0)
  );
  const cardSales = roundMoney(
    todaySales.filter((s) => s.paymentMethod === 'tarjeta').reduce((sum, s) => sum + s.total, 0)
  );
  const totalRevenue = roundMoney(cashSales + cardSales);
  const deliveryFees = roundMoney(todaySales.reduce((sum, s) => sum + (s.deliveryFee || 0), 0));
  const estimatedCostOfGoods = roundMoney(
    todaySales.reduce(
      (sum, s) => sum + s.items.reduce((iSum, it) => iSum + (Number(it.cost) || 0) * it.qty, 0),
      0
    )
  );
  const totalPurchases = roundMoney(todayPurchases.reduce((sum, p) => sum + p.totalCost, 0));
  const grossProfit = roundMoney(totalRevenue - deliveryFees - estimatedCostOfGoods);

  const pendingOrders = db.orders.filter((o) => o.status === 'pending').length;
  const activeOrders = db.orders.filter((o) => ['accepted', 'preparing', 'ready', 'on_the_way'].includes(o.status)).length;
  const lowStockProducts = db.products.filter((p) => p.active && p.stock <= p.minStock).length;

  return {
    salesCount: todaySales.length,
    totalRevenue,
    cashSales,
    cardSales,
    deliveryFees,
    totalPurchases,
    estimatedCostOfGoods,
    grossProfit,
    pendingOrders,
    activeOrders,
    lowStockProducts,
    totalProducts: db.products.length,
    totalClients: db.users.length,
  };
}

function getClientScopedData(user) {
  const db = getDb();
  if (!user) {
    return { orders: [], sales: [], notifications: [] };
  }
  const orders = db.orders.filter((o) => o.userId === user.id);
  const orderIds = new Set(orders.map((o) => o.id));
  const sales = db.sales
    .filter((s) => s.orderId && orderIds.has(s.orderId))
    .map(stripSaleCosts);
  const notifications = db.notifications.filter((n) => n.audience === 'client' && n.userId === user.id);
  return { orders, sales, notifications };
}

function serveStatic(reqPath, res) {
  let rel = reqPath;
  if (rel === '/' || rel === '/index.html') rel = 'index.html';
  else if (rel === '/cliente' || rel === '/cliente/') rel = 'cliente.html';
  else if (rel === '/admin' || rel === '/admin/') rel = 'admin.html';
  else rel = rel.replace(/^\/+/, '');

  const resolved = path.resolve(PUBLIC_DIR, rel);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(resolved, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('No encontrado');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=3600',
    });
    fs.createReadStream(resolved).pipe(res);
  });
}

function formatMoney(n) {
  return `$${roundMoney(n).toFixed(2)} MXN`;
}

async function handleApi(req, res, urlObj) {
  const method = req.method;
  const pathname = urlObj.pathname;
  const db = getDb();

  // Health check (for Render)
  if (method === 'GET' && pathname === '/api/health') {
    const storage = getStorageInfo();
    return sendJson(res, 200, {
      ok: true,
      ts: Date.now(),
      storage: storage.mode,
      persistent: storage.persistent,
    });
  }

  // SSE stream (role- and user-scoped so no private data leaks between clients)
  if (method === 'GET' && pathname === '/api/events') {
    const requestedRole = urlObj.searchParams.get('role') || 'client';
    let role = 'public';
    let userId = null;

    if (requestedRole === 'admin' && isAdminAuthenticated(req)) {
      role = 'admin';
    } else if (requestedRole === 'client') {
      const user = getAuthenticatedUser(req);
      if (user) {
        role = 'client';
        userId = user.id;
      }
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, role, ts: Date.now() })}\n\n`);
    const client = { res, role, userId };
    sseClients.add(client);
    req.on('close', () => sseClients.delete(client));
    return;
  }

  // ==================== CLIENT AUTH ====================
  if (method === 'GET' && pathname === '/api/auth/config') {
    const gCfg = getGoogleConfig();
    return sendJson(res, 200, {
      googleClientId: gCfg.googleClientId,
      googleAuthEnabled: gCfg.googleAuthEnabled,
    });
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    const user = getAuthenticatedUser(req);
    if (!user) return sendJson(res, 401, { user: null, error: 'No hay sesión activa.' });
    return sendJson(res, 200, { user: safeUser(user) });
  }

  if (method === 'POST' && pathname === '/api/auth/register') {
    const ip = getClientIp(req);
    const rate = clientRegisterLimiter.check(ip);
    if (!rate.allowed) {
      return sendJson(res, 429, { error: 'Demasiados intentos. Espera unos minutos e intenta de nuevo.' });
    }
    const body = await readBody(req);
    const username = normalizeUsername(body.username);
    const email = normalizeEmail(body.email);
    const password = String(body.password || '');
    const fullName = String(body.fullName || '').trim().slice(0, 80);
    const phone = String(body.phone || '').trim().slice(0, 30);

    if (!isValidUsername(username)) {
      return sendJson(res, 400, {
        error: 'El usuario debe tener entre 3 y 30 caracteres (solo letras, números, punto, guion o guion bajo).',
      });
    }
    if (!isValidEmail(email)) {
      return sendJson(res, 400, { error: 'Ingresa un correo electrónico válido.' });
    }
    if (password.length < 6) {
      return sendJson(res, 400, { error: 'La contraseña debe tener al menos 6 caracteres.' });
    }
    if (db.users.some((u) => normalizeUsername(u.username) === username)) {
      return sendJson(res, 409, { error: 'Ese nombre de usuario ya está ocupado. Elige otro.' });
    }
    if (db.users.some((u) => normalizeEmail(u.email) === email)) {
      return sendJson(res, 409, { error: 'Ya existe una cuenta registrada con ese correo electrónico.' });
    }

    const now = new Date().toISOString();
    const user = {
      id: `usr-${db.counters.user++}`,
      username,
      email,
      passwordHash: hashPassword(password),
      googleId: null,
      authProvider: 'local',
      fullName: fullName || username,
      phone,
      address: '',
      references: '',
      avatarUrl: '',
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    };
    db.users.push(user);
    const { token, maxAgeSec } = await createSession('client', user.id);
    clientRegisterLimiter.reset(ip);
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(
      res,
      201,
      { ok: true, user: safeUser(user), token },
      { 'Set-Cookie': buildCookie(CLIENT_COOKIE, token, maxAgeSec, req) }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const ip = getClientIp(req);
    const rate = clientLoginLimiter.check(ip);
    if (!rate.allowed) {
      return sendJson(res, 429, { error: 'Demasiados intentos fallidos. Intenta de nuevo en unos minutos.' });
    }
    const body = await readBody(req);
    const rawId = String(body.identifier ?? body.email ?? body.username ?? '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!rawId || !password) {
      return sendJson(res, 400, { error: 'Ingresa tu usuario o correo electrónico y tu contraseña.' });
    }

    const user = db.users.find(
      (u) => normalizeEmail(u.email) === rawId || normalizeUsername(u.username) === rawId
    );
    if (!user) {
      clientLoginLimiter.recordFailure(ip);
      return sendJson(res, 401, { error: 'Usuario, correo o contraseña incorrectos.' });
    }
    if (!user.passwordHash) {
      return sendJson(res, 401, {
        error: 'Esta cuenta se creó con Google. Usa "Continuar con Google" para entrar.',
      });
    }
    if (!verifyPassword(password, user.passwordHash)) {
      clientLoginLimiter.recordFailure(ip);
      return sendJson(res, 401, { error: 'Usuario, correo o contraseña incorrectos.' });
    }

    clientLoginLimiter.reset(ip);
    user.lastLoginAt = new Date().toISOString();
    const { token, maxAgeSec } = await createSession('client', user.id);
    return sendJson(
      res,
      200,
      { ok: true, user: safeUser(user), token },
      { 'Set-Cookie': buildCookie(CLIENT_COOKIE, token, maxAgeSec, req) }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/google') {
    const gCfg = getGoogleConfig();
    if (!gCfg.googleAuthEnabled) {
      return sendJson(res, 503, {
        error: 'El inicio de sesión con Google todavía no está configurado en el servidor.',
      });
    }
    const body = await readBody(req);
    let googleUser;
    try {
      googleUser = await verifyGoogleIdToken(body.credential, gCfg.googleClientId);
    } catch (err) {
      return sendJson(res, 401, { error: err.message || 'No se pudo verificar tu cuenta de Google.' });
    }

    const now = new Date().toISOString();
    let user = db.users.find(
      (u) => (u.googleId && u.googleId === googleUser.sub) || normalizeEmail(u.email) === googleUser.email
    );
    let isNew = false;

    if (user) {
      user.googleId = googleUser.sub;
      user.avatarUrl = googleUser.picture || user.avatarUrl || '';
      if (!user.fullName && googleUser.name) user.fullName = googleUser.name;
      user.authProvider = user.passwordHash ? 'both' : 'google';
      user.lastLoginAt = now;
      user.updatedAt = now;
    } else {
      isNew = true;
      user = {
        id: `usr-${db.counters.user++}`,
        username: suggestUsernameFromEmail(googleUser.email, db.users),
        email: googleUser.email,
        passwordHash: null,
        googleId: googleUser.sub,
        authProvider: 'google',
        fullName: googleUser.name || googleUser.email.split('@')[0],
        phone: '',
        address: '',
        references: '',
        avatarUrl: googleUser.picture || '',
        createdAt: now,
        updatedAt: now,
        lastLoginAt: now,
      };
      db.users.push(user);
      broadcastAdmin('summary_updated', computeSummary());
    }

    const { token, maxAgeSec } = await createSession('client', user.id);
    return sendJson(
      res,
      isNew ? 201 : 200,
      { ok: true, user: safeUser(user), token, isNew },
      { 'Set-Cookie': buildCookie(CLIENT_COOKIE, token, maxAgeSec, req) }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    await revokeToken(getClientTokenFromReq(req), 'client');
    return sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': buildCookie(CLIENT_COOKIE, '', 0, req) }
    );
  }

  if (method === 'PATCH' && pathname === '/api/auth/profile') {
    const user = requireClient(req, res);
    if (!user) return;
    const body = await readBody(req);

    if (body.username !== undefined) {
      const nextUsername = normalizeUsername(body.username);
      if (!isValidUsername(nextUsername)) {
        return sendJson(res, 400, {
          error: 'El usuario debe tener entre 3 y 30 caracteres (letras, números, punto, guion o guion bajo).',
        });
      }
      const conflict = db.users.find(
        (u) => u.id !== user.id && normalizeUsername(u.username) === nextUsername
      );
      if (conflict) return sendJson(res, 409, { error: 'Ese nombre de usuario ya está en uso.' });
      user.username = nextUsername;
    }
    if (body.fullName !== undefined) user.fullName = String(body.fullName).trim().slice(0, 80);
    if (body.phone !== undefined) user.phone = String(body.phone).trim().slice(0, 30);
    if (body.address !== undefined) user.address = String(body.address).trim().slice(0, 220);
    if (body.references !== undefined) user.references = String(body.references).trim().slice(0, 220);
    user.updatedAt = new Date().toISOString();
    await saveDbAsync();
    return sendJson(res, 200, { ok: true, user: safeUser(user) });
  }

  if (method === 'POST' && pathname === '/api/auth/change-password') {
    const user = requireClient(req, res);
    if (!user) return;
    const body = await readBody(req);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');

    if (user.passwordHash && !verifyPassword(currentPassword, user.passwordHash)) {
      return sendJson(res, 401, { error: 'Tu contraseña actual es incorrecta.' });
    }
    if (newPassword.length < 6) {
      return sendJson(res, 400, { error: 'La nueva contraseña debe tener al menos 6 caracteres.' });
    }

    user.passwordHash = hashPassword(newPassword);
    user.authProvider = user.googleId ? 'both' : 'local';
    user.updatedAt = new Date().toISOString();
    const currentToken = getClientTokenFromReq(req);
    revokeUserSessions(user.id, currentToken ? hashToken(currentToken) : null);
    await saveDbAsync();
    return sendJson(res, 200, { ok: true, user: safeUser(user) });
  }

  // ==================== ADMIN AUTH ====================
  if (method === 'POST' && (pathname === '/api/admin/login' || pathname === '/api/admin/verify-pin')) {
    const ip = getClientIp(req);
    const rate = adminLoginLimiter.check(ip);
    if (!rate.allowed) {
      return sendJson(res, 429, {
        ok: false,
        error: `Demasiados intentos fallidos. Espera ${Math.max(1, Math.ceil(rate.retryAfterSec / 60))} min.`,
      });
    }

    const body = await readBody(req);
    const rawIdentifier = String(body.identifier ?? body.username ?? body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? body.pin ?? '');
    const admin = db.adminAccount;

    if (!password) {
      return sendJson(res, 400, { ok: false, error: 'Ingresa la contraseña del administrador.' });
    }
    if (rawIdentifier) {
      const validUser = normalizeUsername(admin.username);
      const validEmail = normalizeEmail(admin.email);
      if (rawIdentifier !== validUser && (!validEmail || rawIdentifier !== validEmail)) {
        adminLoginLimiter.recordFailure(ip);
        return sendJson(res, 401, { ok: false, error: 'Usuario o contraseña incorrectos.' });
      }
    }
    if (!verifyPassword(password, admin.passwordHash)) {
      adminLoginLimiter.recordFailure(ip);
      return sendJson(res, 401, { ok: false, error: 'Usuario o contraseña incorrectos.' });
    }

    adminLoginLimiter.reset(ip);
    const { token, maxAgeSec } = await createSession('admin');
    return sendJson(
      res,
      200,
      { ok: true, token, admin: safeAdmin(admin), error: null },
      { 'Set-Cookie': buildCookie(ADMIN_COOKIE, token, maxAgeSec, req) }
    );
  }

  if (method === 'GET' && pathname === '/api/admin/me') {
    if (!requireAdmin(req, res)) return;
    return sendJson(res, 200, { admin: safeAdmin(db.adminAccount) });
  }

  if (method === 'POST' && pathname === '/api/admin/change-password') {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    const admin = db.adminAccount;

    if (!verifyPassword(currentPassword, admin.passwordHash)) {
      return sendJson(res, 401, { error: 'La contraseña actual es incorrecta.' });
    }

    const policy = checkAdminPasswordPolicy(newPassword);
    if (!policy.ok) {
      return sendJson(res, 400, { error: policy.error });
    }

    if (body.username !== undefined && String(body.username).trim() !== '') {
      const nextUser = normalizeUsername(body.username);
      if (!isValidUsername(nextUser)) {
        return sendJson(res, 400, {
          error: 'El usuario de administrador debe tener entre 3 y 30 caracteres válidos.',
        });
      }
      admin.username = nextUser;
    }

    if (body.email !== undefined) {
      const nextEmail = normalizeEmail(body.email);
      if (nextEmail && !isValidEmail(nextEmail)) {
        return sendJson(res, 400, { error: 'Ingresa un correo electrónico válido para el administrador.' });
      }
      admin.email = nextEmail;
    }

    admin.passwordHash = hashPassword(newPassword);
    admin.usingDefaultPassword = false;
    admin.updatedAt = new Date().toISOString();

    // Rotate session and revoke all other admin sessions
    revokeOtherAdminSessions(null);
    const { token, maxAgeSec } = await createSession('admin');
    return sendJson(
      res,
      200,
      { ok: true, token, admin: safeAdmin(admin) },
      { 'Set-Cookie': buildCookie(ADMIN_COOKIE, token, maxAgeSec, req) }
    );
  }

  if (method === 'PATCH' && pathname === '/api/admin/account') {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const currentPassword = String(body.currentPassword || '');
    const admin = db.adminAccount;

    if (!verifyPassword(currentPassword, admin.passwordHash)) {
      return sendJson(res, 401, { error: 'Confirma tu contraseña actual para modificar la cuenta de administrador.' });
    }
    if (body.username !== undefined) {
      const nextUser = normalizeUsername(body.username);
      if (!isValidUsername(nextUser)) {
        return sendJson(res, 400, {
          error: 'El usuario de administrador debe tener entre 3 y 30 caracteres válidos.',
        });
      }
      admin.username = nextUser;
    }
    if (body.email !== undefined) {
      const nextEmail = normalizeEmail(body.email);
      if (nextEmail && !isValidEmail(nextEmail)) {
        return sendJson(res, 400, { error: 'Ingresa un correo electrónico válido.' });
      }
      admin.email = nextEmail;
    }
    admin.updatedAt = new Date().toISOString();
    await saveDbAsync();
    return sendJson(res, 200, { ok: true, admin: safeAdmin(admin) });
  }

  if (method === 'POST' && pathname === '/api/admin/logout') {
    await revokeToken(getAdminTokenFromReq(req), 'admin');
    return sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': buildCookie(ADMIN_COOKIE, '', 0, req) }
    );
  }

  if (method === 'GET' && pathname === '/api/admin/clients') {
    if (!requireAdmin(req, res)) return;
    const list = db.users
      .map((u) => {
        const userOrders = db.orders.filter((o) => o.userId === u.id);
        const totalSpent = roundMoney(
          userOrders
            .filter((o) => o.paid || o.status === 'delivered')
            .reduce((sum, o) => sum + Number(o.total || 0), 0)
        );
        return {
          ...safeUser(u),
          ordersCount: userOrders.length,
          totalSpent,
        };
      })
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return sendJson(res, 200, list);
  }

  // ==================== BOOTSTRAP ====================
  if (method === 'GET' && pathname === '/api/bootstrap') {
    const requestedRole = urlObj.searchParams.get('role') || 'client';
    const isAdmin = requestedRole === 'admin';
    if (isAdmin) {
      if (!requireAdmin(req, res)) return;
      return sendJson(res, 200, {
        settings: adminSettings(db.settings),
        admin: safeAdmin(db.adminAccount),
        products: db.products,
        orders: db.orders,
        sales: db.sales,
        purchases: db.purchases,
        notifications: db.notifications.filter((n) => n.audience === 'admin'),
        summary: computeSummary(),
        storage: getStorageInfo(),
      });
    }

    const user = getAuthenticatedUser(req);
    const scoped = getClientScopedData(user);
    return sendJson(res, 200, {
      settings: publicSettings(db.settings),
      products: publicProducts(db.products),
      user: safeUser(user),
      orders: scoped.orders,
      sales: scoped.sales,
      notifications: scoped.notifications,
    });
  }

  if (method === 'GET' && pathname === '/api/summary') {
    if (!requireAdmin(req, res)) return;
    return sendJson(res, 200, computeSummary());
  }

  // ==================== SETTINGS ====================
  if (method === 'GET' && pathname === '/api/settings') {
    return sendJson(res, 200, isAdminAuthenticated(req) ? adminSettings(db.settings) : publicSettings(db.settings));
  }

  if (method === 'PATCH' && pathname === '/api/settings') {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const allowed = [
      'businessName',
      'tagline',
      'address',
      'phone',
      'ticketFooter',
      'defaultDeliveryFee',
      'googleClientId',
      'storeOpen',
      'soundEnabled',
    ];
    for (const key of allowed) {
      if (body[key] !== undefined) {
        if (key === 'defaultDeliveryFee') {
          db.settings[key] = Math.max(0, roundMoney(body[key]));
        } else if (key === 'googleClientId') {
          db.settings[key] = String(body[key] || '').trim();
        } else {
          db.settings[key] = body[key];
        }
      }
    }
    await saveDbAsync();
    broadcastPublic('settings_updated', publicSettings(db.settings));
    return sendJson(res, 200, adminSettings(db.settings));
  }

  // ==================== PRODUCTS ====================
  if (method === 'GET' && pathname === '/api/products') {
    const isAdmin = isAdminAuthenticated(req);
    return sendJson(res, 200, isAdmin ? db.products : publicProducts(db.products));
  }

  if (method === 'POST' && pathname === '/api/products') {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    if (!body.name || !String(body.name).trim()) {
      return sendJson(res, 400, { error: 'El nombre del producto es obligatorio.' });
    }
    const product = {
      id: `p-${db.counters.product++}`,
      name: String(body.name).trim(),
      category: String(body.category || 'Cafés').trim(),
      description: String(body.description || '').trim(),
      price: Math.max(0, roundMoney(body.price || 0)),
      cost: Math.max(0, roundMoney(body.cost || 0)),
      stock: Math.max(0, Math.floor(Number(body.stock || 0))),
      minStock: Math.max(0, Math.floor(Number(body.minStock ?? 5))),
      unit: String(body.unit || 'pieza').trim(),
      image: String(body.image || '/assets/latte.jpg').trim(),
      active: body.active !== false,
    };
    db.products.unshift(product);
    await saveDbAsync();
    broadcastPublic('products_updated', publicProducts(db.products));
    broadcastAdmin('admin_products_changed', { ts: Date.now() });
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(res, 201, product);
  }

  const productAdjustMatch = pathname.match(/^\/api\/products\/([^/]+)\/adjust-stock$/);
  if (method === 'POST' && productAdjustMatch) {
    if (!requireAdmin(req, res)) return;
    const product = db.products.find((p) => p.id === productAdjustMatch[1]);
    if (!product) return sendJson(res, 404, { error: 'Producto no encontrado.' });
    const body = await readBody(req);
    if (body.setStock !== undefined) {
      product.stock = Math.max(0, Math.floor(Number(body.setStock)));
    } else if (body.delta !== undefined) {
      product.stock = Math.max(0, product.stock + Math.floor(Number(body.delta)));
    }
    checkLowStock(product);
    await saveDbAsync();
    broadcastPublic('products_updated', publicProducts(db.products));
    broadcastAdmin('admin_products_changed', { ts: Date.now() });
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(res, 200, product);
  }

  const productMatch = pathname.match(/^\/api\/products\/([^/]+)$/);
  if (method === 'PATCH' && productMatch) {
    if (!requireAdmin(req, res)) return;
    const product = db.products.find((p) => p.id === productMatch[1]);
    if (!product) return sendJson(res, 404, { error: 'Producto no encontrado.' });
    const body = await readBody(req);
    if (body.name !== undefined) product.name = String(body.name).trim();
    if (body.category !== undefined) product.category = String(body.category).trim();
    if (body.description !== undefined) product.description = String(body.description).trim();
    if (body.price !== undefined) product.price = Math.max(0, roundMoney(body.price));
    if (body.cost !== undefined) product.cost = Math.max(0, roundMoney(body.cost));
    if (body.stock !== undefined) product.stock = Math.max(0, Math.floor(Number(body.stock)));
    if (body.minStock !== undefined) product.minStock = Math.max(0, Math.floor(Number(body.minStock)));
    if (body.unit !== undefined) product.unit = String(body.unit).trim();
    if (body.image !== undefined) product.image = String(body.image).trim();
    if (body.active !== undefined) product.active = Boolean(body.active);
    await saveDbAsync();
    broadcastPublic('products_updated', publicProducts(db.products));
    broadcastAdmin('admin_products_changed', { ts: Date.now() });
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(res, 200, product);
  }

  if (method === 'DELETE' && productMatch) {
    if (!requireAdmin(req, res)) return;
    const idx = db.products.findIndex((p) => p.id === productMatch[1]);
    if (idx === -1) return sendJson(res, 404, { error: 'Producto no encontrado.' });
    db.products.splice(idx, 1);
    await saveDbAsync();
    broadcastPublic('products_updated', publicProducts(db.products));
    broadcastAdmin('admin_products_changed', { ts: Date.now() });
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(res, 200, { ok: true });
  }

  // ==================== ORDERS ====================
  if (method === 'GET' && pathname === '/api/orders') {
    if (isAdminAuthenticated(req)) {
      return sendJson(res, 200, db.orders);
    }
    const user = requireClient(req, res);
    if (!user) return;
    return sendJson(res, 200, db.orders.filter((o) => o.userId === user.id));
  }

  if (method === 'POST' && pathname === '/api/orders') {
    const user = requireClient(req, res);
    if (!user) return;
    if (!db.settings.storeOpen) {
      return sendJson(res, 400, { error: 'Por el momento Delicias Erika no está recibiendo pedidos.' });
    }
    const body = await readBody(req);
    const clientName = String(body.clientName || user.fullName || user.username || '').trim();
    const clientPhone = String(body.clientPhone || user.phone || '').trim();
    const type = body.type === 'delivery' ? 'delivery' : 'pickup';
    const address = String(body.address || user.address || '').trim();
    const references = String(body.references || user.references || '').trim();
    const rawItems = Array.isArray(body.items) ? body.items : [];

    if (!clientName) return sendJson(res, 400, { error: 'Ingresa tu nombre para enviar el pedido.' });
    if (!clientPhone) return sendJson(res, 400, { error: 'Ingresa tu número de teléfono.' });
    if (type === 'delivery' && !address) {
      return sendJson(res, 400, { error: 'Ingresa la dirección para el envío a domicilio.' });
    }
    if (rawItems.length === 0) return sendJson(res, 400, { error: 'Tu carrito está vacío.' });

    const items = [];
    for (const ri of rawItems) {
      const prod = db.products.find((p) => p.id === ri.productId);
      if (!prod || !prod.active) {
        return sendJson(res, 400, { error: 'El producto solicitado ya no está disponible.' });
      }
      const qty = Math.max(1, Math.floor(Number(ri.qty || 1)));
      if (prod.stock < qty) {
        return sendJson(res, 400, {
          error: `Stock insuficiente para "${prod.name}". Disponibles: ${prod.stock}.`,
        });
      }
      items.push({
        productId: prod.id,
        name: prod.name,
        price: prod.price,
        qty,
        note: String(ri.note || '').trim(),
      });
    }

    // Update user profile defaults for convenience next time
    user.fullName = clientName;
    user.phone = clientPhone;
    if (type === 'delivery') {
      user.address = address;
      user.references = references;
    }
    user.updatedAt = new Date().toISOString();

    const subtotal = roundMoney(items.reduce((sum, it) => sum + it.price * it.qty, 0));
    const num = db.counters.order++;
    const now = new Date().toISOString();
    const order = {
      id: `ord-${num}`,
      folio: `PED-${num}`,
      userId: user.id,
      clientUsername: user.username,
      clientEmail: user.email,
      clientName,
      clientPhone,
      type,
      address: type === 'delivery' ? address : '',
      references: type === 'delivery' ? references : '',
      paymentPreference: body.paymentPreference === 'tarjeta' ? 'tarjeta' : 'efectivo',
      notes: String(body.notes || '').trim(),
      items,
      subtotal,
      deliveryFee: 0,
      total: subtotal,
      estimatedTime: '',
      status: 'pending',
      rejectionReason: '',
      paid: false,
      saleId: null,
      createdAt: now,
      updatedAt: now,
    };

    db.orders.unshift(order);
    const itemsSummary = items.map((i) => `${i.qty}x ${i.name}`).join(', ');
    addNotification({
      audience: 'admin',
      orderId: order.id,
      title:
        type === 'delivery'
          ? `Nuevo pedido a domicilio ${order.folio}`
          : `Nuevo pedido para recoger ${order.folio}`,
      message: `${clientName} (@${user.username}): ${itemsSummary} (${formatMoney(subtotal)}).${
        type === 'delivery' ? ' Confirma aceptación y asigna costo de envío.' : ' Revisa y acepta el pedido.'
      }`,
      type: 'new_order',
    });

    await saveDbAsync();
    broadcastAdmin('order_created', order);
    broadcastUser(order.userId, 'order_created', order);
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(res, 201, order);
  }

  const orderAcceptMatch = pathname.match(/^\/api\/orders\/([^/]+)\/accept$/);
  if (method === 'POST' && orderAcceptMatch) {
    if (!requireAdmin(req, res)) return;
    const order = db.orders.find((o) => o.id === orderAcceptMatch[1]);
    if (!order) return sendJson(res, 404, { error: 'Pedido no encontrado.' });
    if (order.status !== 'pending') {
      return sendJson(res, 400, { error: 'Este pedido ya fue procesado.' });
    }
    const body = await readBody(req);
    const deliveryFee =
      order.type === 'delivery' ? Math.max(0, roundMoney(body.deliveryFee ?? db.settings.defaultDeliveryFee)) : 0;
    const estimatedTime = String(body.estimatedTime || (order.type === 'delivery' ? '30–45 min' : '15–20 min')).trim();

    for (const item of order.items) {
      const prod = db.products.find((p) => p.id === item.productId);
      if (prod) {
        prod.stock = Math.max(0, prod.stock - item.qty);
        checkLowStock(prod);
      }
    }

    order.deliveryFee = deliveryFee;
    order.total = roundMoney(order.subtotal + deliveryFee);
    order.estimatedTime = estimatedTime;
    order.status = 'accepted';
    order.updatedAt = new Date().toISOString();

    const message =
      order.type === 'delivery'
        ? `¡Delicias Erika aceptó tu pedido! Subtotal: ${formatMoney(order.subtotal)} + Envío: ${formatMoney(
            deliveryFee
          )} = Total: ${formatMoney(order.total)}. Tiempo estimado: ${estimatedTime}.`
        : `¡Delicias Erika aceptó tu pedido para recoger! Total: ${formatMoney(
            order.total
          )}. Tiempo estimado: ${estimatedTime}.`;

    addNotification({
      audience: 'client',
      userId: order.userId || null,
      orderId: order.id,
      clientPhone: order.clientPhone,
      title: `Pedido ${order.folio} aceptado`,
      message,
      type: 'order_accepted',
    });

    await saveDbAsync();
    broadcastAdmin('order_updated', order);
    broadcastUser(order.userId, 'order_updated', order);
    broadcastPublic('products_updated', publicProducts(db.products));
    broadcastAdmin('admin_products_changed', { ts: Date.now() });
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(res, 200, order);
  }

  const orderRejectMatch = pathname.match(/^\/api\/orders\/([^/]+)\/reject$/);
  if (method === 'POST' && orderRejectMatch) {
    if (!requireAdmin(req, res)) return;
    const order = db.orders.find((o) => o.id === orderRejectMatch[1]);
    if (!order) return sendJson(res, 404, { error: 'Pedido no encontrado.' });
    if (order.status !== 'pending') {
      return sendJson(res, 400, { error: 'Solo se pueden rechazar pedidos pendientes.' });
    }
    const body = await readBody(req);
    const reason = String(body.reason || 'Por el momento no podemos surtir este pedido.').trim();
    order.status = 'rejected';
    order.rejectionReason = reason;
    order.updatedAt = new Date().toISOString();

    addNotification({
      audience: 'client',
      userId: order.userId || null,
      orderId: order.id,
      clientPhone: order.clientPhone,
      title: `Pedido ${order.folio} no pudo ser aceptado`,
      message: `Motivo: ${reason}`,
      type: 'order_rejected',
    });

    await saveDbAsync();
    broadcastAdmin('order_updated', order);
    broadcastUser(order.userId, 'order_updated', order);
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(res, 200, order);
  }

  const orderStatusMatch = pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
  if (method === 'POST' && orderStatusMatch) {
    if (!requireAdmin(req, res)) return;
    const order = db.orders.find((o) => o.id === orderStatusMatch[1]);
    if (!order) return sendJson(res, 404, { error: 'Pedido no encontrado.' });
    const body = await readBody(req);
    const allowed = ['accepted', 'preparing', 'ready', 'on_the_way', 'delivered'];
    if (!allowed.includes(body.status)) {
      return sendJson(res, 400, { error: 'Estado inválido.' });
    }
    order.status = body.status;
    order.updatedAt = new Date().toISOString();

    const statusLabels = {
      accepted: 'aceptado',
      preparing: 'en preparación',
      ready: 'listo para recoger en tienda',
      on_the_way: 'en camino a tu domicilio',
      delivered: 'entregado. ¡Gracias por tu compra!',
    };
    addNotification({
      audience: 'client',
      userId: order.userId || null,
      orderId: order.id,
      clientPhone: order.clientPhone,
      title: `Actualización de ${order.folio}`,
      message: `Tu pedido ahora está ${statusLabels[body.status]}. Total: ${formatMoney(order.total)}.`,
      type: 'order_status',
    });

    await saveDbAsync();
    broadcastAdmin('order_updated', order);
    broadcastUser(order.userId, 'order_updated', order);
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(res, 200, order);
  }

  const orderCheckoutMatch = pathname.match(/^\/api\/orders\/([^/]+)\/checkout$/);
  if (method === 'POST' && orderCheckoutMatch) {
    if (!requireAdmin(req, res)) return;
    const order = db.orders.find((o) => o.id === orderCheckoutMatch[1]);
    if (!order) return sendJson(res, 404, { error: 'Pedido no encontrado.' });
    if (order.paid) return sendJson(res, 400, { error: 'Este pedido ya fue cobrado.' });
    if (order.status === 'pending' || order.status === 'rejected') {
      return sendJson(res, 400, { error: 'Primero debes aceptar el pedido antes de cobrarlo.' });
    }

    const body = await readBody(req);
    const paymentMethod = body.paymentMethod === 'tarjeta' ? 'tarjeta' : 'efectivo';
    let amountReceived = order.total;
    let changeGiven = 0;

    if (paymentMethod === 'efectivo') {
      amountReceived = roundMoney(body.amountReceived ?? order.total);
      if (amountReceived < order.total) {
        return sendJson(res, 400, { error: 'El efectivo recibido es menor al total a cobrar.' });
      }
      changeGiven = roundMoney(amountReceived - order.total);
    }

    const saleItems = order.items.map((it) => {
      const prod = db.products.find((p) => p.id === it.productId);
      return {
        productId: it.productId,
        name: it.name,
        price: it.price,
        cost: prod ? prod.cost : 0,
        qty: it.qty,
      };
    });

    const saleNum = db.counters.sale++;
    const sale = {
      id: `sale-${saleNum}`,
      folio: `TKT-${saleNum}`,
      orderId: order.id,
      orderFolio: order.folio,
      userId: order.userId || null,
      source: 'order',
      clientName: order.clientName,
      type: order.type,
      items: saleItems,
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      total: order.total,
      paymentMethod,
      amountReceived,
      changeGiven,
      cardRef: paymentMethod === 'tarjeta' ? String(body.cardRef || '').trim() : '',
      createdAt: new Date().toISOString(),
    };

    db.sales.unshift(sale);
    order.paid = true;
    order.saleId = sale.id;
    order.updatedAt = new Date().toISOString();
    if (body.markDelivered) {
      order.status = 'delivered';
    }

    addNotification({
      audience: 'client',
      userId: order.userId || null,
      orderId: order.id,
      clientPhone: order.clientPhone,
      title: `Ticket ${sale.folio} generado`,
      message: `Pago registrado (${paymentMethod === 'efectivo' ? 'Efectivo' : 'Tarjeta'}). Total: ${formatMoney(
        sale.total
      )}${paymentMethod === 'efectivo' && changeGiven > 0 ? ` · Cambio: ${formatMoney(changeGiven)}` : ''}.`,
      type: 'ticket_ready',
    });

    await saveDbAsync();
    broadcastAdmin('sale_created', sale);
    broadcastUser(order.userId, 'sale_created', stripSaleCosts(sale));
    broadcastAdmin('order_updated', order);
    broadcastUser(order.userId, 'order_updated', order);
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(res, 201, { sale, order });
  }

  // ==================== SALES (Direct POS) ====================
  if (method === 'GET' && pathname === '/api/sales') {
    if (isAdminAuthenticated(req)) {
      return sendJson(res, 200, db.sales);
    }
    const user = requireClient(req, res);
    if (!user) return;
    const orderIds = new Set(db.orders.filter((o) => o.userId === user.id).map((o) => o.id));
    return sendJson(
      res,
      200,
      db.sales.filter((s) => s.orderId && orderIds.has(s.orderId)).map(stripSaleCosts)
    );
  }

  if (method === 'POST' && pathname === '/api/sales') {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0) {
      return sendJson(res, 400, { error: 'Agrega al menos un producto para cobrar.' });
    }

    const items = [];
    for (const ri of rawItems) {
      const prod = db.products.find((p) => p.id === ri.productId);
      if (!prod) return sendJson(res, 400, { error: 'Producto no encontrado en el inventario.' });
      const qty = Math.max(1, Math.floor(Number(ri.qty || 1)));
      if (prod.stock < qty) {
        return sendJson(res, 400, {
          error: `Stock insuficiente para "${prod.name}". Disponibles: ${prod.stock}.`,
        });
      }
      items.push({
        productId: prod.id,
        name: prod.name,
        price: prod.price,
        cost: prod.cost,
        qty,
      });
    }

    const subtotal = roundMoney(items.reduce((sum, it) => sum + it.price * it.qty, 0));
    const deliveryFee = body.type === 'delivery' ? Math.max(0, roundMoney(body.deliveryFee || 0)) : 0;
    const total = roundMoney(subtotal + deliveryFee);
    const paymentMethod = body.paymentMethod === 'tarjeta' ? 'tarjeta' : 'efectivo';
    let amountReceived = total;
    let changeGiven = 0;

    if (paymentMethod === 'efectivo') {
      amountReceived = roundMoney(body.amountReceived ?? total);
      if (amountReceived < total) {
        return sendJson(res, 400, { error: 'El efectivo recibido es menor al total de la venta.' });
      }
      changeGiven = roundMoney(amountReceived - total);
    }

    for (const it of items) {
      const prod = db.products.find((p) => p.id === it.productId);
      if (prod) {
        prod.stock = Math.max(0, prod.stock - it.qty);
        checkLowStock(prod);
      }
    }

    const saleNum = db.counters.sale++;
    const sale = {
      id: `sale-${saleNum}`,
      folio: `TKT-${saleNum}`,
      orderId: null,
      orderFolio: null,
      userId: null,
      source: 'pos',
      clientName: String(body.clientName || 'Cliente Mostrador').trim() || 'Cliente Mostrador',
      type: body.type === 'delivery' ? 'delivery' : 'pickup',
      items,
      subtotal,
      deliveryFee,
      total,
      paymentMethod,
      amountReceived,
      changeGiven,
      cardRef: paymentMethod === 'tarjeta' ? String(body.cardRef || '').trim() : '',
      createdAt: new Date().toISOString(),
    };

    db.sales.unshift(sale);
    await saveDbAsync();
    broadcastAdmin('sale_created', sale);
    broadcastPublic('products_updated', publicProducts(db.products));
    broadcastAdmin('admin_products_changed', { ts: Date.now() });
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(res, 201, sale);
  }

  // ==================== PURCHASES ====================
  if (method === 'GET' && pathname === '/api/purchases') {
    if (!requireAdmin(req, res)) return;
    return sendJson(res, 200, db.purchases);
  }

  if (method === 'POST' && pathname === '/api/purchases') {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const prod = db.products.find((p) => p.id === body.productId);
    if (!prod) return sendJson(res, 404, { error: 'Selecciona un producto válido.' });
    const qty = Math.max(1, Math.floor(Number(body.qty || 0)));
    const unitCost = Math.max(0, roundMoney(body.unitCost ?? prod.cost));
    const totalCost = roundMoney(qty * unitCost);

    prod.stock += qty;
    if (body.updateCost !== false && unitCost > 0) {
      prod.cost = unitCost;
    }

    const num = db.counters.purchase++;
    const purchase = {
      id: `pur-${num}`,
      folio: `CMP-${num}`,
      supplier: String(body.supplier || 'Proveedor general').trim(),
      productId: prod.id,
      productName: prod.name,
      qty,
      unitCost,
      totalCost,
      paymentMethod: body.paymentMethod === 'tarjeta' ? 'tarjeta' : 'efectivo',
      notes: String(body.notes || '').trim(),
      createdAt: new Date().toISOString(),
    };

    db.purchases.unshift(purchase);
    await saveDbAsync();
    broadcastAdmin('purchase_created', purchase);
    broadcastPublic('products_updated', publicProducts(db.products));
    broadcastAdmin('admin_products_changed', { ts: Date.now() });
    broadcastAdmin('summary_updated', computeSummary());
    return sendJson(res, 201, { purchase, product: prod });
  }

  // ==================== NOTIFICATIONS ====================
  if (method === 'GET' && pathname === '/api/notifications') {
    const audience = urlObj.searchParams.get('audience') || 'client';
    if (audience === 'admin') {
      if (!requireAdmin(req, res)) return;
      return sendJson(res, 200, db.notifications.filter((n) => n.audience === 'admin'));
    }
    const user = requireClient(req, res);
    if (!user) return;
    return sendJson(
      res,
      200,
      db.notifications.filter((n) => n.audience === 'client' && n.userId === user.id)
    );
  }

  if (method === 'POST' && pathname === '/api/notifications/read-all') {
    const body = await readBody(req);
    const audience = body.audience === 'admin' ? 'admin' : 'client';
    if (audience === 'admin') {
      if (!requireAdmin(req, res)) return;
      for (const n of db.notifications) {
        if (n.audience === 'admin') n.read = true;
      }
      await saveDbAsync();
      return sendJson(res, 200, { ok: true });
    }
    const user = requireClient(req, res);
    if (!user) return;
    for (const n of db.notifications) {
      if (n.audience === 'client' && n.userId === user.id) n.read = true;
    }
    await saveDbAsync();
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/reset') {
    if (!requireAdmin(req, res)) return;
    await resetDbAsync({ preserveAccounts: true });
    broadcastPublic('reset', { ok: true });
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'Ruta API no encontrada' });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }
    serveStatic(urlObj.pathname, res);
  } catch (err) {
    console.error('Server error:', err);
    sendJson(res, 500, { error: err.message || 'Error interno del servidor' });
  }
});

async function start() {
  try {
    await initDb();
  } catch (err) {
    console.error('❌ Error fatal al inicializar la base de datos:', err.message);
    process.exit(1);
  }

  server.listen(PORT, '0.0.0.0', () => {
    const gCfg = getGoogleConfig();
    const storage = getStorageInfo();
    console.log(`\n☕ Delicias Erika listo en http://localhost:${PORT}`);
    console.log(`   • Portal principal:   http://localhost:${PORT}/`);
    console.log(`   • App del Cliente:    http://localhost:${PORT}/cliente`);
    console.log(`   • App Administrador:  http://localhost:${PORT}/admin`);
    console.log(`   • Almacenamiento:     ${storage.label} (${storage.persistent ? 'PERMANENTE' : 'TEMPORAL'})`);
    console.log(`   • Google Sign-In:     ${gCfg.googleAuthEnabled ? 'Configurado' : 'Pendiente (configura GOOGLE_CLIENT_ID)'}\n`);
  });
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nRecibido ${signal}. Guardando cambios y cerrando servidor...`);
  server.close(async () => {
    await closeDb();
    process.exit(0);
  });
  setTimeout(async () => {
    await closeDb();
    process.exit(0);
  }, 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start();
