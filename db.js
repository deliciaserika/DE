'use strict';

const fs = require('fs');
const path = require('path');
const { hashPassword, normalizeEmail, normalizeUsername } = require('./auth');

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

const DATABASE_URL = String(
  process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.PG_CONNECTION_STRING || ''
).trim();

const USE_POSTGRES = Boolean(DATABASE_URL);
const HAS_CUSTOM_DATA_DIR = Boolean(String(process.env.DATA_DIR || '').trim());
const IS_RENDER = Boolean(process.env.RENDER || process.env.RENDER_SERVICE_ID);

const STATE_KEYS = [
  'settings',
  'adminAccount',
  'users',
  'sessions',
  'counters',
  'products',
  'orders',
  'sales',
  'purchases',
  'notifications',
];

function createDefaultAdminAccount(legacyPin) {
  const envUser = process.env.ADMIN_USER ? normalizeUsername(process.env.ADMIN_USER) : '';
  const envEmail = process.env.ADMIN_EMAIL ? normalizeEmail(process.env.ADMIN_EMAIL) : '';
  const envPass = process.env.ADMIN_PASSWORD ? String(process.env.ADMIN_PASSWORD) : '';
  const initialPassword = envPass || (legacyPin ? String(legacyPin) : '1234');
  return {
    username: envUser || 'admin',
    email: envEmail || '',
    passwordHash: hashPassword(initialPassword),
    usingDefaultPassword: !envPass && initialPassword === '1234',
    updatedAt: new Date().toISOString(),
  };
}

function createSeedData() {
  const now = new Date();
  const isoMinusMin = (m) => new Date(now.getTime() - m * 60000).toISOString();

  return {
    settings: {
      businessName: 'Delicias Erika',
      tagline: 'Café de especialidad y repostería artesanal',
      address: 'Av. Reforma #142, Col. Centro',
      phone: '55 1234 5678',
      ticketFooter: '¡Gracias por tu preferencia! Vuelve pronto a Delicias Erika.',
      defaultDeliveryFee: 30,
      googleClientId: '',
      currency: 'MXN',
      storeOpen: true,
      soundEnabled: true,
    },
    adminAccount: createDefaultAdminAccount(),
    users: [],
    sessions: [],
    counters: {
      product: 13,
      order: 103,
      sale: 202,
      purchase: 303,
      notification: 4,
      user: 1,
    },
    products: [
      {
        id: 'p-1',
        name: 'Latte Artesanal',
        category: 'Cafés',
        description: 'Espresso doble con leche vaporizada sedosa y arte latte.',
        price: 62,
        cost: 22,
        stock: 38,
        minStock: 10,
        unit: 'taza',
        image: '/assets/latte.jpg',
        active: true,
      },
      {
        id: 'p-2',
        name: 'Capuchino Clásico',
        category: 'Cafés',
        description: 'Espresso intenso coronado con espuma cremosa y canela opcional.',
        price: 58,
        cost: 20,
        stock: 30,
        minStock: 8,
        unit: 'taza',
        image: '/assets/latte.jpg',
        active: true,
      },
      {
        id: 'p-3',
        name: 'Americano de la Casa',
        category: 'Cafés',
        description: 'Grano de altura recién molido con notas a chocolate y nuez.',
        price: 45,
        cost: 12,
        stock: 45,
        minStock: 12,
        unit: 'taza',
        image: '/assets/hero.jpg',
        active: true,
      },
      {
        id: 'p-4',
        name: 'Frappé de Caramelo',
        category: 'Frías',
        description: 'Espresso helado, leche, crema batida y caramelo artesanal.',
        price: 78,
        cost: 28,
        stock: 22,
        minStock: 6,
        unit: 'vaso',
        image: '/assets/frappe.jpg',
        active: true,
      },
      {
        id: 'p-5',
        name: 'Matcha Latte Helado',
        category: 'Frías',
        description: 'Té matcha ceremonial en capas con leche fría ligeramente dulce.',
        price: 75,
        cost: 30,
        stock: 5,
        minStock: 8,
        unit: 'vaso',
        image: '/assets/matcha.jpg',
        active: true,
      },
      {
        id: 'p-6',
        name: 'Frappé Mocha Oscuro',
        category: 'Frías',
        description: 'Mezcla fría de cacao amargo, espresso y crema batida.',
        price: 80,
        cost: 29,
        stock: 16,
        minStock: 6,
        unit: 'vaso',
        image: '/assets/frappe.jpg',
        active: true,
      },
      {
        id: 'p-7',
        name: 'Croissant de Chocolate',
        category: 'Repostería',
        description: 'Hojaldre de mantequilla recién horneado con chocolate semi-amargo.',
        price: 48,
        cost: 18,
        stock: 4,
        minStock: 6,
        unit: 'pieza',
        image: '/assets/reposteria.jpg',
        active: true,
      },
      {
        id: 'p-8',
        name: 'Pastel de Zanahoria',
        category: 'Repostería',
        description: 'Rebanada esponjosa con nuez, especias y betún de queso crema.',
        price: 68,
        cost: 25,
        stock: 12,
        minStock: 4,
        unit: 'rebanada',
        image: '/assets/reposteria.jpg',
        active: true,
      },
      {
        id: 'p-9',
        name: 'Chilaquiles Verdes',
        category: 'Desayunos',
        description: 'Totopos crujientes en salsa verde casera, crema, queso, aguacate y huevo.',
        price: 115,
        cost: 42,
        stock: 15,
        minStock: 5,
        unit: 'plato',
        image: '/assets/chilaquiles.jpg',
        active: true,
      },
      {
        id: 'p-10',
        name: 'Panini de Pavo y Aguacate',
        category: 'Desayunos',
        description: 'Pan artesanal tostado con pechuga de pavo, queso derretido y arúgula.',
        price: 98,
        cost: 36,
        stock: 11,
        minStock: 4,
        unit: 'orden',
        image: '/assets/panini.jpg',
        active: true,
      },
      {
        id: 'p-11',
        name: 'Paquete Mañanero Erika',
        category: 'Desayunos',
        description: 'Chilaquiles verdes o panini + Americano o Latte artesanal.',
        price: 145,
        cost: 55,
        stock: 10,
        minStock: 3,
        unit: 'combo',
        image: '/assets/chilaquiles.jpg',
        active: true,
      },
      {
        id: 'p-12',
        name: 'Chai Latte Caliente',
        category: 'Cafés',
        description: 'Infusión especiada de canela, cardamomo y jengibre con leche.',
        price: 66,
        cost: 21,
        stock: 20,
        minStock: 5,
        unit: 'taza',
        image: '/assets/latte.jpg',
        active: true,
      },
    ],
    orders: [
      {
        id: 'ord-101',
        folio: 'PED-101',
        clientName: 'Sofía Martínez',
        clientPhone: '55 8765 4321',
        type: 'delivery',
        address: 'Calle Tulipanes 28, Int. 3, Col. Jardines',
        references: 'Portón blanco frente al parque',
        paymentPreference: 'efectivo',
        notes: 'Sin azúcar en el matcha por favor.',
        items: [
          { productId: 'p-5', name: 'Matcha Latte Helado', price: 75, qty: 1, note: 'Sin azúcar' },
          { productId: 'p-7', name: 'Croissant de Chocolate', price: 48, qty: 2, note: '' },
        ],
        subtotal: 171,
        deliveryFee: 0,
        total: 171,
        estimatedTime: '',
        status: 'pending',
        rejectionReason: '',
        paid: false,
        saleId: null,
        createdAt: isoMinusMin(7),
        updatedAt: isoMinusMin(7),
      },
      {
        id: 'ord-102',
        folio: 'PED-102',
        clientName: 'Carlos Mendoza',
        clientPhone: '55 3344 5566',
        type: 'pickup',
        address: '',
        references: '',
        paymentPreference: 'tarjeta',
        notes: 'Llego en 15 minutos.',
        items: [
          { productId: 'p-1', name: 'Latte Artesanal', price: 62, qty: 2, note: 'Leche deslactosada' },
          { productId: 'p-10', name: 'Panini de Pavo y Aguacate', price: 98, qty: 1, note: '' },
        ],
        subtotal: 222,
        deliveryFee: 0,
        total: 222,
        estimatedTime: '15–20 min',
        status: 'preparing',
        rejectionReason: '',
        paid: false,
        saleId: null,
        createdAt: isoMinusMin(24),
        updatedAt: isoMinusMin(18),
      },
    ],
    sales: [
      {
        id: 'sale-201',
        folio: 'TKT-201',
        orderId: null,
        source: 'pos',
        clientName: 'Cliente Mostrador',
        type: 'pickup',
        items: [
          { productId: 'p-1', name: 'Latte Artesanal', price: 62, cost: 22, qty: 1 },
          { productId: 'p-8', name: 'Pastel de Zanahoria', price: 68, cost: 25, qty: 1 },
        ],
        subtotal: 130,
        deliveryFee: 0,
        total: 130,
        paymentMethod: 'efectivo',
        amountReceived: 200,
        changeGiven: 70,
        cardRef: '',
        createdAt: isoMinusMin(52),
      },
    ],
    purchases: [
      {
        id: 'pur-301',
        folio: 'CMP-301',
        supplier: 'Tostadores Sierra Azul',
        productId: 'p-1',
        productName: 'Latte Artesanal',
        qty: 20,
        unitCost: 21,
        totalCost: 420,
        paymentMethod: 'efectivo',
        notes: 'Reposición de grano y leche barista',
        createdAt: isoMinusMin(180),
      },
      {
        id: 'pur-302',
        folio: 'CMP-302',
        supplier: 'Panadería La Espiga',
        productId: 'p-7',
        productName: 'Croissant de Chocolate',
        qty: 12,
        unitCost: 17,
        totalCost: 204,
        paymentMethod: 'tarjeta',
        notes: 'Horneado de la mañana',
        createdAt: isoMinusMin(240),
      },
    ],
    notifications: [
      {
        id: 'not-1',
        audience: 'admin',
        orderId: 'ord-101',
        title: 'Nuevo pedido a domicilio PED-101',
        message: 'Sofía Martínez pidió 1x Matcha Latte Helado, 2x Croissant de Chocolate ($171.00 MXN). Revisa y asigna envío.',
        type: 'new_order',
        read: false,
        createdAt: isoMinusMin(7),
      },
      {
        id: 'not-2',
        audience: 'client',
        orderId: 'ord-102',
        clientPhone: '55 3344 5566',
        title: 'Pedido PED-102 aceptado',
        message: 'Tu pedido está en preparación. Total: $222.00 MXN. Tiempo estimado: 15–20 min.',
        type: 'order_accepted',
        read: false,
        createdAt: isoMinusMin(18),
      },
      {
        id: 'not-3',
        audience: 'admin',
        orderId: null,
        title: 'Stock bajo en 2 productos',
        message: 'Croissant de Chocolate (4) y Matcha Latte Helado (5) están debajo del mínimo.',
        type: 'low_stock',
        read: false,
        createdAt: isoMinusMin(35),
      },
    ],
  };
}

let db = null;
let pool = null;
let initialized = false;
let lastSavedAt = null;
let lastSaveError = null;
let saveQueue = Promise.resolve();

function getStorageInfo() {
  if (USE_POSTGRES) {
    return {
      mode: 'postgres',
      persistent: true,
      isRender: IS_RENDER,
      label: 'PostgreSQL permanente',
      description: 'El menú, la contraseña de administrador, las cuentas y los pedidos se guardan de forma permanente en PostgreSQL.',
      lastSavedAt,
      lastSaveError,
    };
  }
  if (HAS_CUSTOM_DATA_DIR) {
    return {
      mode: 'disk',
      persistent: true,
      isRender: IS_RENDER,
      label: 'Disco persistente',
      description: `Datos guardados en el directorio persistente configurado (DATA_DIR).`,
      lastSavedAt,
      lastSaveError,
    };
  }
  return {
    mode: 'file',
    persistent: false,
    isRender: IS_RENDER,
    label: IS_RENDER ? 'Temporal (se borra en Render)' : 'Archivo local (data/db.json)',
    description: IS_RENDER
      ? 'Render reinicia el disco local al dormir o redesplegar. Configura la variable DATABASE_URL (PostgreSQL) o un Persistent Disk (DATA_DIR) para que los cambios del menú y la contraseña sean permanentes.'
      : 'Guardando localmente en data/db.json. Al desplegar en Render, configura DATABASE_URL (PostgreSQL) para persistencia permanente.',
    lastSavedAt,
    lastSaveError,
  };
}

function buildPgPoolConfig(connectionString) {
  let ssl = undefined;
  try {
    const parsed = new URL(connectionString);
    const host = (parsed.hostname || '').toLowerCase();
    const sslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    if (sslMode === 'disable' || (isLocal && !sslMode)) {
      ssl = false;
    } else if (sslMode === 'verify-full' || sslMode === 'verify-ca') {
      ssl = { rejectUnauthorized: true };
    } else {
      ssl = { rejectUnauthorized: false };
    }
  } catch {
    ssl = { rejectUnauthorized: false };
  }

  return {
    connectionString,
    ssl,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  };
}

function pruneExpiredSessions(targetDb = db) {
  if (!targetDb || !Array.isArray(targetDb.sessions)) return false;
  const now = Date.now();
  const before = targetDb.sessions.length;
  targetDb.sessions = targetDb.sessions.filter((s) => s && Number(s.expiresAt) > now);
  return targetDb.sessions.length !== before;
}

function migrateDb(data) {
  let changed = false;
  const defaults = createSeedData();

  for (const key of STATE_KEYS) {
    if (data[key] === undefined || data[key] === null) {
      data[key] = defaults[key];
      changed = true;
    }
  }
  if (!data.settings || typeof data.settings !== 'object') {
    data.settings = defaults.settings;
    changed = true;
  }
  if (data.settings.googleClientId === undefined) {
    data.settings.googleClientId = '';
    changed = true;
  }
  const legacyPin = data.settings.adminPin;
  if (!data.adminAccount || !data.adminAccount.passwordHash) {
    data.adminAccount = createDefaultAdminAccount(legacyPin);
    changed = true;
  }
  if ('adminPin' in data.settings) {
    delete data.settings.adminPin;
    changed = true;
  }
  if (!Array.isArray(data.users)) {
    data.users = [];
    changed = true;
  }
  if (!Array.isArray(data.sessions)) {
    data.sessions = [];
    changed = true;
  }
  if (!Array.isArray(data.products)) {
    data.products = defaults.products;
    changed = true;
  }
  if (!Array.isArray(data.orders)) {
    data.orders = [];
    changed = true;
  }
  if (!Array.isArray(data.sales)) {
    data.sales = [];
    changed = true;
  }
  if (!Array.isArray(data.purchases)) {
    data.purchases = [];
    changed = true;
  }
  if (!Array.isArray(data.notifications)) {
    data.notifications = [];
    changed = true;
  }
  if (!data.counters || typeof data.counters !== 'object') {
    data.counters = defaults.counters;
    changed = true;
  }
  if (typeof data.counters.user !== 'number') {
    data.counters.user = data.users.length + 1;
    changed = true;
  }
  if (pruneExpiredSessions(data)) {
    changed = true;
  }
  return changed;
}

function writeFileDbSync(targetDb) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(targetDb, null, 2), 'utf8');
  fs.renameSync(tmp, DB_PATH);
  lastSavedAt = new Date().toISOString();
  lastSaveError = null;
}

function readExistingFileDb() {
  if (!fs.existsSync(DB_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  } catch (err) {
    const backupPath = `${DB_PATH}.corrupt.${Date.now()}`;
    try {
      fs.copyFileSync(DB_PATH, backupPath);
      console.error(`Aviso: db.json corrupto respaldado en ${backupPath}:`, err.message);
    } catch {
      // ignore backup error
    }
    return null;
  }
}

function ensureFileDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const existing = readExistingFileDb();
  if (!existing) {
    const seed = createSeedData();
    writeFileDbSync(seed);
    return seed;
  }
  if (migrateDb(existing)) {
    writeFileDbSync(existing);
  }
  return existing;
}

function serializeForPostgres(targetDb) {
  const keys = [];
  const values = [];
  for (const key of STATE_KEYS) {
    keys.push(key);
    values.push(JSON.stringify(targetDb[key] ?? null));
  }
  return { keys, values };
}

async function execPostgresSave({ keys, values }) {
  const sql = `
    INSERT INTO app_state (key, value, updated_at)
    SELECT k, v::jsonb, NOW()
    FROM UNNEST($1::text[], $2::text[]) AS t(k, v)
    ON CONFLICT (key) DO UPDATE
      SET value = EXCLUDED.value,
          updated_at = NOW()
  `;
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await pool.query(sql, [keys, values]);
      lastSavedAt = new Date().toISOString();
      lastSaveError = null;
      return;
    } catch (err) {
      lastErr = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  }
  lastSaveError = lastErr ? lastErr.message : 'Error desconocido al guardar en PostgreSQL';
  console.error('❌ Error al guardar en PostgreSQL:', lastSaveError);
  throw lastErr;
}

function enqueuePostgresSave(targetDb) {
  // Capture JSON snapshot synchronously so later in-memory edits cannot race with the DB write.
  const snapshot = serializeForPostgres(targetDb);
  const task = saveQueue.then(
    () => execPostgresSave(snapshot),
    () => execPostgresSave(snapshot)
  );
  saveQueue = task.catch(() => {});
  return task;
}

async function initPostgres() {
  const { Pool } = require('pg');
  pool = new Pool(buildPgPoolConfig(DATABASE_URL));
  pool.on('error', (err) => {
    console.error('Error inesperado en el pool de PostgreSQL:', err.message);
  });

  // Retry initial connection (serverless Postgres providers like Neon may take a moment to wake up).
  let lastErr = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS app_state (
          key TEXT PRIMARY KEY,
          value JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      console.warn(`Reintentando conexión a PostgreSQL (${attempt}/5): ${err.message}`);
      await new Promise((r) => setTimeout(r, attempt * 1000));
    }
  }
  if (lastErr) {
    throw new Error(`No se pudo conectar a PostgreSQL: ${lastErr.message}`);
  }

  const res = await pool.query('SELECT key, value FROM app_state');
  if (res.rows.length === 0) {
    // Migrate local db.json automatically if present; otherwise create initial seed data.
    const localExisting = readExistingFileDb();
    const initial = localExisting || createSeedData();
    migrateDb(initial);
    db = initial;
    await execPostgresSave(serializeForPostgres(db));
    console.log(
      localExisting
        ? '✅ Datos locales de data/db.json migrados automáticamente a PostgreSQL.'
        : '✅ Base de datos PostgreSQL inicializada con datos iniciales.'
    );
    return db;
  }

  const loaded = {};
  for (const row of res.rows) {
    loaded[row.key] = row.value;
  }
  const changed = migrateDb(loaded);
  db = loaded;
  if (changed) {
    await execPostgresSave(serializeForPostgres(db));
  }
  console.log(`✅ Datos cargados permanentemente desde PostgreSQL (${db.products.length} productos, ${db.users.length} clientes).`);
  return db;
}

async function initDb() {
  if (initialized) return db;
  if (USE_POSTGRES) {
    db = await initPostgres();
  } else {
    db = ensureFileDb();
    if (IS_RENDER && !HAS_CUSTOM_DATA_DIR) {
      console.warn('⚠️  ADVERTENCIA: Ejecutando en Render SIN DATABASE_URL ni DATA_DIR.');
      console.warn('    El disco local de Render es temporal: los cambios del menú y la contraseña');
      console.warn('    se borrarán cuando el servicio duerma o se redespliegue.');
      console.warn('    Configura DATABASE_URL (PostgreSQL) en Render -> Environment.');
    }
  }
  initialized = true;
  return db;
}

function getDb() {
  if (!db) {
    if (USE_POSTGRES) {
      throw new Error('La base de datos PostgreSQL aún no está inicializada. Llama a await initDb() primero.');
    }
    db = ensureFileDb();
    initialized = true;
  }
  return db;
}

function saveDb(nextDb = db) {
  db = nextDb;
  if (USE_POSTGRES) {
    // Keep fire-and-forget safe for any synchronous caller while still persisting in order.
    enqueuePostgresSave(db).catch(() => {});
    return;
  }
  writeFileDbSync(db);
}

async function saveDbAsync(nextDb = db) {
  db = nextDb;
  if (USE_POSTGRES) {
    await enqueuePostgresSave(db);
    return;
  }
  writeFileDbSync(db);
}

async function flushDb() {
  if (USE_POSTGRES) {
    await saveQueue;
  }
}

async function closeDb() {
  await flushDb();
  if (pool) {
    await pool.end().catch(() => {});
    pool = null;
  }
}

function buildResetData({ preserveAccounts = true } = {}) {
  const prevAdmin = preserveAccounts && db ? db.adminAccount : null;
  const prevUsers = preserveAccounts && db && Array.isArray(db.users) ? db.users : null;
  const prevSessions = preserveAccounts && db && Array.isArray(db.sessions) ? db.sessions : null;
  const prevUserCounter = preserveAccounts && db && db.counters ? db.counters.user : null;
  const prevGoogleClientId = preserveAccounts && db && db.settings ? db.settings.googleClientId : '';

  const seed = createSeedData();
  if (prevAdmin) seed.adminAccount = prevAdmin;
  if (prevUsers) seed.users = prevUsers;
  if (prevSessions) seed.sessions = prevSessions;
  if (typeof prevUserCounter === 'number') seed.counters.user = prevUserCounter;
  if (prevGoogleClientId) seed.settings.googleClientId = prevGoogleClientId;
  return seed;
}

function resetDb(options = { preserveAccounts: true }) {
  const seed = buildResetData(options);
  saveDb(seed);
  return db;
}

async function resetDbAsync(options = { preserveAccounts: true }) {
  const seed = buildResetData(options);
  await saveDbAsync(seed);
  return db;
}

module.exports = {
  initDb,
  getDb,
  saveDb,
  saveDbAsync,
  flushDb,
  closeDb,
  resetDb,
  resetDbAsync,
  pruneExpiredSessions,
  getStorageInfo,
  DATA_DIR,
};
