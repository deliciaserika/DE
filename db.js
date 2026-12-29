'use strict';

const fs = require('fs');
const path = require('path');
const { hashPassword, normalizeEmail, normalizeUsername } = require('./auth');

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');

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

function pruneExpiredSessions(targetDb = db) {
  if (!targetDb || !Array.isArray(targetDb.sessions)) return false;
  const now = Date.now();
  const before = targetDb.sessions.length;
  targetDb.sessions = targetDb.sessions.filter((s) => s && Number(s.expiresAt) > now);
  return targetDb.sessions.length !== before;
}

function migrateDb(data) {
  let changed = false;
  if (!data.settings || typeof data.settings !== 'object') {
    data.settings = {};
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
  if (!data.counters || typeof data.counters !== 'object') {
    data.counters = {};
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

function ensureDb() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    const seed = createSeedData();
    saveDb(seed);
    return seed;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    if (migrateDb(parsed)) {
      saveDb(parsed);
    }
    return parsed;
  } catch {
    const seed = createSeedData();
    saveDb(seed);
    return seed;
  }
}

let db = null;

function saveDb(nextDb = db) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(nextDb, null, 2), 'utf8');
  fs.renameSync(tmp, DB_PATH);
  db = nextDb;
}

db = ensureDb();

function getDb() {
  return db;
}

function resetDb({ preserveAccounts = true } = {}) {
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
  saveDb(seed);
  return db;
}

module.exports = { getDb, saveDb, resetDb, pruneExpiredSessions, DATA_DIR };
