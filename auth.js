'use strict';

const crypto = require('crypto');

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

let jwksCache = { keys: [], expiresAt: 0 };

function hashPassword(password) {
  const plain = String(password || '');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  try {
    const derived = crypto.scryptSync(String(password || ''), salt, 64);
    const expected = Buffer.from(hexHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

function isValidEmail(email) {
  if (!email || email.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function normalizeUsername(raw) {
  return String(raw || '').trim().toLowerCase();
}

function isValidUsername(username) {
  return /^[a-z0-9._-]{3,30}$/.test(username);
}

function suggestUsernameFromEmail(email, existingUsers = []) {
  const prefix = String(email || 'cliente')
    .split('@')[0]
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 22);
  const base = prefix.length >= 3 ? prefix : `cliente${prefix}`;
  const taken = new Set(existingUsers.map((u) => String(u.username || '').toLowerCase()));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 10000; i++) {
    const candidate = `${base.slice(0, 26)}${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `cliente_${crypto.randomBytes(3).toString('hex')}`;
}

function checkAdminPasswordPolicy(password) {
  const pwd = String(password || '');
  if (pwd.length < 8) {
    return { ok: false, error: 'La nueva contraseña de administrador debe tener al menos 8 caracteres.' };
  }
  if (pwd.length > 128) {
    return { ok: false, error: 'La contraseña es demasiado larga (máximo 128 caracteres).' };
  }
  const hasLetter = /[a-zA-Z]/.test(pwd);
  const hasDigit = /\d/.test(pwd);
  const hasSymbol = /[^a-zA-Z0-9]/.test(pwd);
  if (pwd.length < 10 && !(hasLetter && (hasDigit || hasSymbol))) {
    return {
      ok: false,
      error: 'Usa al menos 8 caracteres combinando letras y números (o mínimo 10 caracteres).',
    };
  }
  return { ok: true, error: null };
}

function parseCookies(header) {
  const out = {};
  if (!header || typeof header !== 'string') return out;
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isSecureRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || Boolean(req.socket && req.socket.encrypted);
}

function buildCookie(name, value, maxAgeSeconds, req) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
  ];
  if (isSecureRequest(req)) parts.push('Secure');
  return parts.join('; ');
}

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function fetchGoogleJwks(forceRefresh = false) {
  if (!forceRefresh && jwksCache.keys.length > 0 && Date.now() < jwksCache.expiresAt) {
    return jwksCache.keys;
  }
  const res = await fetch(GOOGLE_CERTS_URL, {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error('No se pudo contactar a Google para validar la sesión.');
  }
  const data = await res.json();
  if (!data || !Array.isArray(data.keys)) {
    throw new Error('Respuesta inválida de certificados de Google.');
  }
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.min(86400, Math.max(300, Number(maxAgeMatch[1]))) : 3600;
  jwksCache = {
    keys: data.keys,
    expiresAt: Date.now() + ttlSec * 1000,
  };
  return jwksCache.keys;
}

async function verifyGoogleIdToken(idToken, expectedClientId) {
  if (!expectedClientId) {
    throw new Error('El inicio de sesión con Google aún no está configurado en el servidor.');
  }
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Token de Google inválido.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Formato de token de Google inválido.');
  }

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8'));
    payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8'));
  } catch {
    throw new Error('No se pudo leer el token de Google.');
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algoritmo de firma de Google no soportado.');
  }

  let keys = await fetchGoogleJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchGoogleJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('No se encontró la clave pública de Google para verificar tu cuenta.');
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const sig = base64UrlDecode(parts[2]);
  if (!verifier.verify(publicKey, sig)) {
    throw new Error('La firma de la cuenta de Google no es válida.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!GOOGLE_ISSUERS.has(payload.iss)) {
    throw new Error('Emisor de token de Google inválido.');
  }
  if (payload.aud !== expectedClientId) {
    throw new Error('El token de Google no corresponde a esta aplicación.');
  }
  if (!payload.exp || Number(payload.exp) < nowSec - 30) {
    throw new Error('La sesión de Google expiró. Intenta nuevamente.');
  }
  if (!payload.email || payload.email_verified !== true) {
    throw new Error('Tu cuenta de Google debe tener un correo electrónico verificado.');
  }

  return {
    sub: String(payload.sub || ''),
    email: normalizeEmail(payload.email),
    name: String(payload.name || '').trim(),
    picture: String(payload.picture || '').trim(),
    emailVerified: true,
  };
}

function createRateLimiter({ maxAttempts = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const buckets = new Map();

  function cleanup() {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (now > entry.resetAt) buckets.delete(key);
    }
  }

  return {
    check(key) {
      cleanup();
      const entry = buckets.get(key);
      if (!entry) return { allowed: true, retryAfterSec: 0 };
      if (Date.now() > entry.resetAt) {
        buckets.delete(key);
        return { allowed: true, retryAfterSec: 0 };
      }
      if (entry.count >= maxAttempts) {
        return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - Date.now()) / 1000) };
      }
      return { allowed: true, retryAfterSec: 0 };
    },
    recordFailure(key) {
      const now = Date.now();
      const entry = buckets.get(key);
      if (!entry || now > entry.resetAt) {
        buckets.set(key, { count: 1, resetAt: now + windowMs });
      } else {
        entry.count += 1;
      }
    },
    reset(key) {
      buckets.delete(key);
    },
  };
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

module.exports = {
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
};
