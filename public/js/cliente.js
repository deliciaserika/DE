'use strict';

(function () {
  const U = window.ErikaUtils;
  U.registerSW();

  let eventSource = null;
  let pendingAfterAuth = null;
  let googleLoaded = false;
  let googleInitializedClientId = '';

  const state = {
    settings: {
      businessName: 'Delicias Erika',
      storeOpen: true,
      defaultDeliveryFee: 30,
      googleClientId: '',
      googleAuthEnabled: false,
    },
    user: null,
    products: [],
    orders: [],
    sales: [],
    notifications: [],
    category: 'Todos',
    search: '',
    activeTab: 'menu',
    authTab: 'login',
    cart: loadJson('erika_cart', []),
    profile: loadJson('erika_profile', {
      clientName: '',
      clientPhone: '',
      type: 'delivery',
      address: '',
      references: '',
      paymentPreference: 'efectivo',
      notes: '',
    }),
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // ignore
    }
  }

  function syncProfileFromUser(user) {
    if (!user) return;
    if (user.fullName) state.profile.clientName = user.fullName;
    else if (!state.profile.clientName) state.profile.clientName = user.username;
    if (user.phone) state.profile.clientPhone = user.phone;
    if (user.address) state.profile.address = user.address;
    if (user.references) state.profile.references = user.references;
    saveJson('erika_profile', state.profile);
  }

  async function bootstrap() {
    try {
      const data = await U.api('/api/bootstrap?role=client');
      state.settings = data.settings;
      state.products = data.products;
      state.user = data.user || null;
      state.orders = data.orders || [];
      state.sales = data.sales || [];
      state.notifications = data.notifications || [];
      if (!state.user && U.getClientToken()) {
        U.clearClientToken();
      }
      if (state.user) syncProfileFromUser(state.user);
      renderAll();
      setupGoogleSignIn();
    } catch (err) {
      U.showToast('Error de conexión', err.message, 'danger');
    }
  }

  function renderAvatarHtml(user) {
    if (user && user.avatarUrl) {
      return `<img src="${U.escapeHtml(user.avatarUrl)}" alt="" referrerpolicy="no-referrer" />`;
    }
    const letter = ((user && (user.fullName || user.username || user.email)) || 'C').charAt(0).toUpperCase();
    return U.escapeHtml(letter);
  }

  function renderAuthHeader() {
    const btnEnter = document.getElementById('btn-open-auth');
    const chip = document.getElementById('btn-open-account');
    const banner = document.getElementById('guest-auth-banner');
    const greeting = document.getElementById('c-greeting');

    if (state.user) {
      btnEnter.classList.add('hidden');
      chip.classList.remove('hidden');
      banner.classList.add('hidden');
      document.getElementById('header-avatar').innerHTML = renderAvatarHtml(state.user);
      document.getElementById('header-username').textContent = `@${state.user.username}`;
      const first = (state.user.fullName || state.user.username || '').split(' ')[0];
      greeting.textContent = first ? `Hola, ${first}, ¿qué se te antoja hoy?` : 'Hola, ¿qué se te antoja hoy?';
    } else {
      btnEnter.classList.remove('hidden');
      chip.classList.add('hidden');
      banner.classList.remove('hidden');
      greeting.textContent = 'Hola, ¿qué se te antoja hoy?';
    }
  }

  function renderAll() {
    document.getElementById('c-biz-name').textContent = state.settings.businessName || 'Delicias Erika';
    document.getElementById('c-tagline').textContent =
      (state.settings.tagline || 'Café de especialidad y repostería artesanal') +
      ' · Pide a domicilio o para recoger';
    const dot = document.getElementById('c-store-dot');
    const lbl = document.getElementById('c-store-label');
    if (state.settings.storeOpen) {
      dot.classList.remove('closed');
      lbl.textContent = 'Abierto ahora';
    } else {
      dot.classList.add('closed');
      lbl.textContent = 'Cerrado temporalmente';
    }

    renderAuthHeader();
    renderCategories();
    renderMenu();
    renderFloatingCart();
    renderOrders();
    renderBadges();
  }

  function renderBadges() {
    const unread = state.user ? state.notifications.filter((n) => !n.read).length : 0;
    const notifBadge = document.getElementById('notif-badge');
    notifBadge.textContent = unread;
    notifBadge.classList.toggle('hidden', unread === 0);

    const activeOrdersCount = state.user
      ? state.orders.filter((o) =>
          ['pending', 'accepted', 'preparing', 'ready', 'on_the_way'].includes(o.status)
        ).length
      : 0;
    const ordersBadge = document.getElementById('orders-badge');
    ordersBadge.textContent = activeOrdersCount;
    ordersBadge.classList.toggle('hidden', activeOrdersCount === 0);
  }

  // ==================== AUTH MODAL & GOOGLE SIGN-IN ====================
  function setAuthTab(tab) {
    state.authTab = tab === 'register' ? 'register' : 'login';
    document.getElementById('auth-tab-login').classList.toggle('active', state.authTab === 'login');
    document.getElementById('auth-tab-register').classList.toggle('active', state.authTab === 'register');
    document.getElementById('login-form').classList.toggle('hidden', state.authTab !== 'login');
    document.getElementById('register-form').classList.toggle('hidden', state.authTab !== 'register');
    document.getElementById('login-error').classList.add('hidden');
    document.getElementById('register-error').classList.add('hidden');
    document.getElementById('auth-modal-title').textContent =
      state.authTab === 'login' ? 'Iniciar sesión' : 'Crear cuenta';
  }

  function openAuthModal(tab = 'login', hintMessage = '', afterAuth = null) {
    pendingAfterAuth = afterAuth;
    setAuthTab(tab);
    const hintEl = document.getElementById('auth-context-hint');
    if (hintMessage) {
      hintEl.textContent = hintMessage;
      hintEl.classList.remove('hidden');
    } else {
      hintEl.classList.add('hidden');
    }
    setupGoogleSignIn();
    document.getElementById('auth-modal').classList.remove('hidden');
  }

  function closeAuthModal() {
    document.getElementById('auth-modal').classList.add('hidden');
  }

  function renderPasswordStrengthBar(inputId, meterId) {
    const val = document.getElementById(inputId).value;
    const info = U.evaluatePasswordStrength(val);
    const meter = document.getElementById(meterId);
    const bars = meter.querySelectorAll('.strength-bar');
    bars.forEach((bar, i) => {
      bar.style.background = i < info.score ? info.color : 'var(--border)';
    });
    const label = meter.querySelector('.strength-label');
    label.textContent = info.label;
    label.style.color = info.color;
  }

  async function onAuthSuccess(data, welcomeTitle) {
    if (data.token) U.setClientToken(data.token);
    state.user = data.user;
    syncProfileFromUser(state.user);
    closeAuthModal();
    await bootstrap();
    connectEvents();
    U.showToast(
      welcomeTitle || `¡Bienvenido, ${state.user.fullName || state.user.username}!`,
      `Sesión iniciada como @${state.user.username}`,
      'success'
    );
    const cb = pendingAfterAuth;
    pendingAfterAuth = null;
    if (typeof cb === 'function') cb();
  }

  async function handleGoogleCredential(response) {
    if (!response || !response.credential) return;
    try {
      const data = await U.api('/api/auth/google', {
        method: 'POST',
        body: { credential: response.credential },
      });
      await onAuthSuccess(
        data,
        data.isNew ? '¡Cuenta creada con Google!' : '¡Sesión iniciada con Google!'
      );
    } catch (err) {
      const errId = state.authTab === 'register' ? 'register-error' : 'login-error';
      const el = document.getElementById(errId);
      el.textContent = err.message;
      el.classList.remove('hidden');
      U.showToast('Google Sign-In', err.message, 'danger');
    }
  }

  function renderGoogleButton() {
    const clientId = state.settings.googleClientId || '';
    const slot = document.getElementById('google-btn-slot');
    const fallback = document.getElementById('google-btn-info');
    const note = document.getElementById('google-pending-note');

    if (!clientId || !state.settings.googleAuthEnabled) {
      slot.classList.add('hidden');
      fallback.classList.remove('hidden');
      note.classList.remove('hidden');
      return;
    }

    fallback.classList.add('hidden');
    note.classList.add('hidden');
    slot.classList.remove('hidden');

    if (!window.google || !window.google.accounts || !window.google.accounts.id) return;

    if (googleInitializedClientId !== clientId) {
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: handleGoogleCredential,
        auto_select: false,
      });
      googleInitializedClientId = clientId;
    }

    slot.innerHTML = '';
    const width = Math.min(360, Math.max(240, (slot.clientWidth || 320)));
    window.google.accounts.id.renderButton(slot, {
      theme: 'outline',
      size: 'large',
      type: 'standard',
      shape: 'rectangular',
      text: 'continue_with',
      logo_alignment: 'left',
      width,
    });
  }

  function setupGoogleSignIn() {
    const clientId = state.settings.googleClientId || '';
    if (!clientId || !state.settings.googleAuthEnabled) {
      renderGoogleButton();
      return;
    }
    if (googleLoaded && window.google && window.google.accounts) {
      renderGoogleButton();
      return;
    }
    if (!document.getElementById('gis-script')) {
      const s = document.createElement('script');
      s.id = 'gis-script';
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => {
        googleLoaded = true;
        renderGoogleButton();
      };
      s.onerror = () => {
        document.getElementById('google-btn-slot').classList.add('hidden');
        document.getElementById('google-btn-info').classList.remove('hidden');
        document.getElementById('google-pending-note').textContent =
          'No se pudo cargar el botón de Google en este momento. Puedes usar tu usuario y correo.';
        document.getElementById('google-pending-note').classList.remove('hidden');
      };
      document.head.appendChild(s);
    }
  }

  function openAccountModal() {
    if (!state.user) {
      openAuthModal('login', 'Inicia sesión para ver tu perfil y cambiar tu contraseña.');
      return;
    }
    const u = state.user;
    document.getElementById('acc-avatar').innerHTML = renderAvatarHtml(u);
    document.getElementById('acc-display-name').textContent = u.fullName || u.username;
    document.getElementById('acc-display-meta').textContent = `@${u.username} · ${u.email}`;
    const badges = [];
    if (u.hasGoogle) badges.push('<span class="badge badge-info">Vinculada con Google</span>');
    if (u.hasPassword) badges.push('<span class="badge badge-ok">Acceso con correo/contraseña</span>');
    document.getElementById('acc-badges').innerHTML = badges.join('');

    document.getElementById('acc-username').value = u.username || '';
    document.getElementById('acc-name').value = u.fullName || '';
    document.getElementById('acc-phone').value = u.phone || '';
    document.getElementById('acc-address').value = u.address || '';
    document.getElementById('acc-refs').value = u.references || '';

    const curWrap = document.getElementById('client-cur-pwd-wrap');
    const curInp = document.getElementById('acc-cur-pwd');
    const pwdTitle = document.getElementById('client-pwd-title');
    const pwdBtn = document.getElementById('btn-acc-pwd-save');
    if (u.hasPassword) {
      curWrap.classList.remove('hidden');
      curInp.required = true;
      pwdTitle.textContent = 'Cambiar contraseña';
      pwdBtn.textContent = 'Actualizar contraseña';
    } else {
      curWrap.classList.add('hidden');
      curInp.required = false;
      pwdTitle.textContent = 'Crear contraseña para entrar también con correo';
      pwdBtn.textContent = 'Crear contraseña';
    }
    document.getElementById('acc-cur-pwd').value = '';
    document.getElementById('acc-new-pwd').value = '';
    document.getElementById('acc-new-pwd-confirm').value = '';
    document.getElementById('acc-pwd-error').classList.add('hidden');
    document.getElementById('account-modal').classList.remove('hidden');
  }

  // ==================== CATEGORIES & MENU ====================
  function renderCategories() {
    const cats = ['Todos', ...new Set(state.products.map((p) => p.category))];
    const container = document.getElementById('c-categories');
    container.innerHTML = cats
      .map(
        (cat) => `
      <button class="pill-tab ${state.category === cat ? 'active' : ''}" data-cat="${U.escapeHtml(cat)}">
        ${U.escapeHtml(cat)}
      </button>`
      )
      .join('');
    container.querySelectorAll('button').forEach((btn) => {
      btn.onclick = () => {
        state.category = btn.dataset.cat;
        renderCategories();
        renderMenu();
      };
    });
  }

  function getCartQty(productId) {
    const item = state.cart.find((c) => c.productId === productId);
    return item ? item.qty : 0;
  }

  function addToCart(productId) {
    const prod = state.products.find((p) => p.id === productId);
    if (!prod || !prod.active || prod.stock <= 0) return;
    const existing = state.cart.find((c) => c.productId === productId);
    if (existing) {
      if (existing.qty >= prod.stock) {
        U.showToast('Stock máximo alcanzado', `Solo quedan ${prod.stock} de ${prod.name}.`, 'warning');
        return;
      }
      existing.qty += 1;
    } else {
      state.cart.push({ productId, qty: 1, note: '' });
    }
    saveJson('erika_cart', state.cart);
    renderMenu();
    renderFloatingCart();
    if (!document.getElementById('cart-drawer').classList.contains('hidden')) {
      renderCartDrawer();
    }
  }

  function updateCartQty(productId, delta) {
    const idx = state.cart.findIndex((c) => c.productId === productId);
    if (idx === -1) return;
    const prod = state.products.find((p) => p.id === productId);
    const nextQty = state.cart[idx].qty + delta;
    if (nextQty <= 0) {
      state.cart.splice(idx, 1);
    } else if (prod && nextQty > prod.stock) {
      U.showToast('Stock máximo alcanzado', `Solo quedan ${prod.stock} disponibles.`, 'warning');
      return;
    } else {
      state.cart[idx].qty = nextQty;
    }
    saveJson('erika_cart', state.cart);
    renderMenu();
    renderFloatingCart();
    if (!document.getElementById('cart-drawer').classList.contains('hidden')) {
      renderCartDrawer();
    }
  }

  function cartTotals() {
    let count = 0;
    let subtotal = 0;
    for (const c of state.cart) {
      const prod = state.products.find((p) => p.id === c.productId);
      if (prod) {
        count += c.qty;
        subtotal += prod.price * c.qty;
      }
    }
    return { count, subtotal };
  }

  function renderMenu() {
    const q = state.search.trim().toLowerCase();
    const list = state.products.filter((p) => {
      if (!p.active) return false;
      if (state.category !== 'Todos' && p.category !== state.category) return false;
      if (q && !`${p.name} ${p.description} ${p.category}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const grid = document.getElementById('c-menu-grid');
    if (list.length === 0) {
      grid.innerHTML = `<div class="empty-state card" style="grid-column:1/-1;">
        <strong>No encontramos productos</strong>
        <p class="muted">Prueba con otra búsqueda o categoría.</p>
      </div>`;
      return;
    }

    grid.innerHTML = list
      .map((p) => {
        const qty = getCartQty(p.id);
        const out = p.stock <= 0;
        const low = p.stock > 0 && p.stock <= p.minStock;
        return `
        <article class="card product-card">
          <div class="product-img-wrap">
            <img src="${U.escapeHtml(p.image)}" alt="${U.escapeHtml(p.name)}" loading="lazy" />
            ${
              out
                ? `<span class="badge badge-danger product-img-badge">Agotado</span>`
                : low
                ? `<span class="badge badge-pending product-img-badge">¡Últimos ${p.stock}!</span>`
                : ''
            }
          </div>
          <div class="product-body">
            <span class="product-cat">${U.escapeHtml(p.category)}</span>
            <h3 class="product-title">${U.escapeHtml(p.name)}</h3>
            <p class="product-desc">${U.escapeHtml(p.description || '')}</p>
            <div class="product-footer">
              <span class="price">${U.money(p.price)}</span>
              ${
                out
                  ? `<button class="btn btn-secondary btn-sm" disabled>Sin stock</button>`
                  : qty === 0
                  ? `<button class="btn btn-primary btn-sm" data-add="${p.id}">+ Agregar</button>`
                  : `<div class="qty-control">
                       <button class="qty-btn" data-dec="${p.id}" aria-label="Quitar uno">−</button>
                       <span class="qty-val tabular">${qty}</span>
                       <button class="qty-btn" data-inc="${p.id}" aria-label="Agregar uno">+</button>
                     </div>`
              }
            </div>
          </div>
        </article>`;
      })
      .join('');

    grid.querySelectorAll('[data-add]').forEach((b) => (b.onclick = () => addToCart(b.dataset.add)));
    grid.querySelectorAll('[data-inc]').forEach((b) => (b.onclick = () => updateCartQty(b.dataset.inc, 1)));
    grid.querySelectorAll('[data-dec]').forEach((b) => (b.onclick = () => updateCartQty(b.dataset.dec, -1)));
  }

  function renderFloatingCart() {
    const { count, subtotal } = cartTotals();
    const bar = document.getElementById('floating-cart');
    bar.classList.toggle('hidden', count === 0 || state.activeTab !== 'menu');
    document.getElementById('fc-count').textContent = count;
    document.getElementById('fc-total').textContent = U.money(subtotal);
  }

  function renderCartDrawer() {
    const body = document.getElementById('cart-body');
    const { count, subtotal } = cartTotals();
    document.getElementById('cart-subtotal').textContent = U.moneyMXN(subtotal);
    const submitBtn = document.getElementById('btn-submit-order');
    submitBtn.disabled = count === 0 || !state.settings.storeOpen;
    submitBtn.textContent = state.user
      ? 'Enviar pedido a Delicias Erika'
      : 'Iniciar sesión y enviar pedido';

    const hint = document.getElementById('cart-delivery-hint');
    hint.textContent =
      state.profile.type === 'delivery'
        ? 'El costo de envío se confirma cuando Delicias Erika acepta tu pedido (te avisaremos por notificación).'
        : 'Recogerás tu pedido en tienda. Sin costo de envío.';

    if (count === 0) {
      body.innerHTML = `<div class="empty-state">
        <strong>Tu carrito está vacío</strong>
        <p class="muted">Agrega cafés, frappés o postres del menú.</p>
      </div>`;
      return;
    }

    const itemsHtml = state.cart
      .map((c) => {
        const prod = state.products.find((p) => p.id === c.productId);
        if (!prod) return '';
        return `
        <div class="card" style="padding:10px 12px;display:flex;flex-direction:column;gap:8px;">
          <div class="row-between">
            <div style="min-width:0;">
              <div style="font-weight:600;font-size:14px;">${U.escapeHtml(prod.name)}</div>
              <div class="muted tabular">${U.money(prod.price)} c/u · ${U.money(prod.price * c.qty)}</div>
            </div>
            <div class="qty-control">
              <button class="qty-btn" data-ddec="${prod.id}">−</button>
              <span class="qty-val tabular">${c.qty}</span>
              <button class="qty-btn" data-dinc="${prod.id}">+</button>
            </div>
          </div>
          <input class="input" style="padding:6px 10px;font-size:12.5px;" data-note="${prod.id}" placeholder="Nota (ej. sin azúcar, leche deslactosada)" value="${U.escapeHtml(c.note || '')}" />
        </div>`;
      })
      .join('');

    body.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:8px;">${itemsHtml}</div>
      <div class="divider"></div>
      ${
        state.user
          ? `<div class="hint-box" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
               <span>Pedido en la cuenta <strong>@${U.escapeHtml(state.user.username)}</strong></span>
               <button type="button" class="btn btn-ghost btn-sm" id="cart-open-account" style="padding:3px 8px;">Mi cuenta</button>
             </div>`
          : `<div class="hint-box" style="background:var(--primary-soft);border-color:#E8CDBE;color:var(--espresso);">
               Para enviar tu pedido necesitas una cuenta (con correo y contraseña o Google). No perderás tu carrito.
             </div>`
      }
      <div class="field">
        <label>¿Cómo deseas recibir tu pedido?</label>
        <div class="pay-toggle">
          <button type="button" class="pay-option ${state.profile.type === 'delivery' ? 'active' : ''}" id="mode-delivery">A domicilio</button>
          <button type="button" class="pay-option ${state.profile.type === 'pickup' ? 'active' : ''}" id="mode-pickup">Recoger en tienda</button>
        </div>
      </div>

      ${
        state.profile.type === 'delivery'
          ? `<div class="delivery-box">
               <strong>Envío a domicilio con aprobación:</strong> Primero le llega tu pedido al administrador de Delicias Erika; si lo acepta, añadirá el costo de envío y recibirás una notificación con el total final.
             </div>`
          : ''
      }

      <div class="grid-2">
        <div class="field">
          <label for="pf-name">Tu nombre *</label>
          <input class="input" id="pf-name" placeholder="Ej. Ana López" value="${U.escapeHtml(state.profile.clientName)}" />
        </div>
        <div class="field">
          <label for="pf-phone">Teléfono / WhatsApp *</label>
          <input class="input" id="pf-phone" type="tel" placeholder="55 1234 5678" value="${U.escapeHtml(state.profile.clientPhone)}" />
        </div>
      </div>

      ${
        state.profile.type === 'delivery'
          ? `<div class="field">
               <label for="pf-address">Dirección de entrega *</label>
               <input class="input" id="pf-address" placeholder="Calle, número, colonia" value="${U.escapeHtml(state.profile.address)}" />
             </div>
             <div class="field">
               <label for="pf-refs">Referencias</label>
               <input class="input" id="pf-refs" placeholder="Color de portón, entre calles..." value="${U.escapeHtml(state.profile.references)}" />
             </div>`
          : ''
      }

      <div class="field">
        <label>Método de pago preferido</label>
        <div class="pay-toggle">
          <button type="button" class="pay-option ${state.profile.paymentPreference === 'efectivo' ? 'active' : ''}" id="pref-efectivo">Efectivo</button>
          <button type="button" class="pay-option ${state.profile.paymentPreference === 'tarjeta' ? 'active' : ''}" id="pref-tarjeta">Tarjeta</button>
        </div>
      </div>

      <div class="field">
        <label for="pf-notes">Notas adicionales</label>
        <textarea class="textarea" id="pf-notes" rows="2" placeholder="Ej. Llevar servilletas extra, pago con billete de $200...">${U.escapeHtml(state.profile.notes)}</textarea>
      </div>
    `;

    const accBtn = document.getElementById('cart-open-account');
    if (accBtn) accBtn.onclick = openAccountModal;

    body.querySelectorAll('[data-dinc]').forEach((b) => (b.onclick = () => updateCartQty(b.dataset.dinc, 1)));
    body.querySelectorAll('[data-ddec]').forEach((b) => (b.onclick = () => updateCartQty(b.dataset.ddec, -1)));
    body.querySelectorAll('[data-note]').forEach((inp) => {
      inp.oninput = () => {
        const it = state.cart.find((c) => c.productId === inp.dataset.note);
        if (it) {
          it.note = inp.value;
          saveJson('erika_cart', state.cart);
        }
      };
    });

    const syncProfileField = (id, key) => {
      const el = document.getElementById(id);
      if (el) {
        el.oninput = () => {
          state.profile[key] = el.value;
          saveJson('erika_profile', state.profile);
        };
      }
    };
    syncProfileField('pf-name', 'clientName');
    syncProfileField('pf-phone', 'clientPhone');
    syncProfileField('pf-address', 'address');
    syncProfileField('pf-refs', 'references');
    syncProfileField('pf-notes', 'notes');

    document.getElementById('mode-delivery').onclick = () => {
      state.profile.type = 'delivery';
      saveJson('erika_profile', state.profile);
      renderCartDrawer();
    };
    document.getElementById('mode-pickup').onclick = () => {
      state.profile.type = 'pickup';
      saveJson('erika_profile', state.profile);
      renderCartDrawer();
    };
    document.getElementById('pref-efectivo').onclick = () => {
      state.profile.paymentPreference = 'efectivo';
      saveJson('erika_profile', state.profile);
      renderCartDrawer();
    };
    document.getElementById('pref-tarjeta').onclick = () => {
      state.profile.paymentPreference = 'tarjeta';
      saveJson('erika_profile', state.profile);
      renderCartDrawer();
    };
  }

  async function submitOrder() {
    if (!state.user) {
      openAuthModal(
        'login',
        'Inicia sesión o crea tu cuenta para enviar tu pedido. Tu carrito se guardará intacto.',
        () => {
          renderCartDrawer();
          document.getElementById('cart-drawer').classList.remove('hidden');
        }
      );
      return;
    }

    const btn = document.getElementById('btn-submit-order');
    btn.disabled = true;
    try {
      const order = await U.api('/api/orders', {
        method: 'POST',
        body: {
          clientName: state.profile.clientName,
          clientPhone: state.profile.clientPhone,
          type: state.profile.type,
          address: state.profile.address,
          references: state.profile.references,
          paymentPreference: state.profile.paymentPreference,
          notes: state.profile.notes,
          items: state.cart,
        },
      });
      state.cart = [];
      state.profile.notes = '';
      saveJson('erika_cart', state.cart);
      saveJson('erika_profile', state.profile);
      if (!state.orders.some((o) => o.id === order.id)) {
        state.orders.unshift(order);
      }
      document.getElementById('cart-drawer').classList.add('hidden');
      switchTab('orders');
      U.showToast(
        `Pedido ${order.folio} enviado`,
        'Te notificaremos en cuanto el administrador lo acepte.',
        'success'
      );
      renderAll();
    } catch (err) {
      if (err.status === 401) {
        state.user = null;
        U.clearClientToken();
        renderAll();
        openAuthModal('login', 'Tu sesión expiró. Inicia sesión para enviar tu pedido.');
        return;
      }
      U.showToast('Revisa tu pedido', err.message, 'danger');
    } finally {
      btn.disabled = false;
    }
  }

  function renderOrders() {
    const container = document.getElementById('c-orders-list');
    if (!state.user) {
      container.innerHTML = `<div class="empty-state card">
        <strong>Inicia sesión para ver tus pedidos</strong>
        <p class="muted">Cada cliente tiene su cuenta privada con su historial de pedidos y tickets.</p>
        <div class="row-gap">
          <button class="btn btn-primary btn-sm" id="orders-btn-register">Crear cuenta</button>
          <button class="btn btn-secondary btn-sm" id="orders-btn-login">Iniciar sesión</button>
        </div>
      </div>`;
      const reg = document.getElementById('orders-btn-register');
      const log = document.getElementById('orders-btn-login');
      if (reg) reg.onclick = () => openAuthModal('register', 'Crea tu cuenta para seguir tus pedidos.');
      if (log) log.onclick = () => openAuthModal('login', 'Inicia sesión para ver tus pedidos.');
      return;
    }

    if (state.orders.length === 0) {
      container.innerHTML = `<div class="empty-state card">
        <strong>Aún no has realizado pedidos</strong>
        <p class="muted">Explora el menú y envía tu primer pedido a Delicias Erika.</p>
        <button class="btn btn-primary btn-sm" id="go-menu-empty">Ir al menú</button>
      </div>`;
      const btn = document.getElementById('go-menu-empty');
      if (btn) btn.onclick = () => switchTab('menu');
      return;
    }

    container.innerHTML = state.orders
      .map((o) => {
        const meta = U.statusMeta(o.status);
        const step = meta.step;
        const sale = o.saleId ? state.sales.find((s) => s.id === o.saleId) : null;
        return `
        <article class="card order-card">
          <div class="order-card-head">
            <div class="row-gap">
              <strong style="font-size:17px;">${U.escapeHtml(o.folio)}</strong>
              <span class="badge ${meta.badge}">${U.escapeHtml(meta.label)}</span>
              <span class="badge badge-neutral">${o.type === 'delivery' ? 'A domicilio' : 'Recoger'}</span>
            </div>
            <span class="muted">${U.escapeHtml(U.formatTimeAgo(o.createdAt))}</span>
          </div>

          ${
            o.status !== 'rejected'
              ? `<div class="order-steps" aria-label="Progreso del pedido">
                   <div class="order-step ${step >= 1 ? (step === 1 ? 'active' : 'done') : ''}"></div>
                   <div class="order-step ${step >= 2 ? (step === 2 ? 'active' : 'done') : ''}"></div>
                   <div class="order-step ${step >= 3 ? (step === 3 ? 'active' : 'done') : ''}"></div>
                   <div class="order-step ${step >= 4 ? 'done' : ''}"></div>
                 </div>
                 <div class="row-between muted" style="font-size:11.5px;margin-top:-6px;">
                   <span>Enviado</span><span>Aceptado</span><span>${o.type === 'delivery' ? 'En camino' : 'Listo'}</span><span>Entregado</span>
                 </div>`
              : `<div class="delivery-box" style="background:var(--danger-soft);border-color:#EBC3BE;color:var(--danger);">
                   <strong>Motivo de rechazo:</strong> ${U.escapeHtml(o.rejectionReason || 'No disponible por el momento.')}
                 </div>`
          }

          <div class="order-items-list">
            ${o.items
              .map(
                (it) => `<div class="order-item-row">
                  <span><strong>${it.qty}x</strong> ${U.escapeHtml(it.name)}${
                  it.note ? ` <em class="muted">(${U.escapeHtml(it.note)})</em>` : ''
                }</span>
                  <span class="tabular">${U.money(it.price * it.qty)}</span>
                </div>`
              )
              .join('')}
          </div>

          ${
            o.status === 'pending' && o.type === 'delivery'
              ? `<div class="delivery-box">Esperando confirmación de Delicias Erika. En breve recibirás el total con el costo de envío incluido.</div>`
              : ''
          }
          ${
            o.status !== 'pending' && o.status !== 'rejected'
              ? `<div class="delivery-box" style="background:var(--success-soft);border-color:#C6DFCF;">
                   <div class="row-between"><span>Subtotal:</span><span class="tabular">${U.money(o.subtotal)}</span></div>
                   ${
                     o.type === 'delivery'
                       ? `<div class="row-between"><span>Envío asignado:</span><span class="tabular">${U.money(o.deliveryFee)}</span></div>`
                       : ''
                   }
                   <div class="row-between" style="font-weight:700;font-size:15px;margin-top:4px;color:var(--success);">
                     <span>Total final:</span><span class="tabular">${U.moneyMXN(o.total)}</span>
                   </div>
                   ${
                     o.estimatedTime
                       ? `<div class="muted" style="margin-top:4px;color:#2A5839;">Tiempo estimado: <strong>${U.escapeHtml(o.estimatedTime)}</strong> · Pago: ${
                           o.paymentPreference === 'tarjeta' ? 'Tarjeta' : 'Efectivo'
                         }</div>`
                       : ''
                   }
                 </div>`
              : `<div class="row-between"><span class="muted">Subtotal estimado (sin envío):</span><strong class="tabular">${U.moneyMXN(o.subtotal)}</strong></div>`
          }

          ${
            sale
              ? `<div class="row-between">
                   <span class="badge badge-ok">Pagado · ${U.escapeHtml(sale.folio)}</span>
                   <button class="btn btn-secondary btn-sm" data-view-ticket="${sale.id}">Ver ticket</button>
                 </div>`
              : ''
          }
        </article>`;
      })
      .join('');

    container.querySelectorAll('[data-view-ticket]').forEach((btn) => {
      btn.onclick = () => {
        const sale = state.sales.find((s) => s.id === btn.dataset.viewTicket);
        if (sale) openTicketModal(sale);
      };
    });
  }

  function openTicketModal(sale) {
    document.getElementById('ticket-modal-body').innerHTML = U.renderTicketHtml(sale, state.settings);
    document.getElementById('ticket-modal').classList.remove('hidden');
  }

  function renderNotificationsModal() {
    const list = document.getElementById('notif-list');
    if (!state.user) {
      list.innerHTML = `<div class="empty-state"><strong>Inicia sesión para ver tus alertas</strong><p class="muted">Aquí aparecerán solo las respuestas de tus pedidos.</p></div>`;
      return;
    }
    if (state.notifications.length === 0) {
      list.innerHTML = `<div class="empty-state"><strong>Sin notificaciones</strong><p class="muted">Aquí aparecerán las respuestas a tus pedidos.</p></div>`;
      return;
    }
    list.innerHTML = state.notifications
      .map(
        (n) => `
      <div class="card" style="padding:12px 14px;border-left:4px solid ${
        n.type === 'order_accepted'
          ? 'var(--success)'
          : n.type === 'order_rejected'
          ? 'var(--danger)'
          : 'var(--primary)'
      };opacity:${n.read ? '0.78' : '1'};">
        <div class="row-between">
          <strong style="font-size:14px;">${U.escapeHtml(n.title)}</strong>
          <span class="muted" style="font-size:11.5px;">${U.escapeHtml(U.formatTimeAgo(n.createdAt))}</span>
        </div>
        <p class="muted" style="margin-top:4px;">${U.escapeHtml(n.message)}</p>
      </div>`
      )
      .join('');
  }

  function switchTab(tab) {
    state.activeTab = tab;
    document.getElementById('view-menu').classList.toggle('hidden', tab !== 'menu');
    document.getElementById('view-orders').classList.toggle('hidden', tab !== 'orders');
    document.getElementById('tab-menu').className = tab === 'menu' ? 'btn btn-secondary btn-sm' : 'btn btn-ghost btn-sm';
    document.getElementById('tab-orders').className = tab === 'orders' ? 'btn btn-secondary btn-sm' : 'btn btn-ghost btn-sm';
    renderFloatingCart();
  }

  // Real-time SSE listener (reconnects after login/logout so cookie scope matches)
  function connectEvents() {
    if (eventSource) {
      try {
        eventSource.close();
      } catch {
        // ignore
      }
      eventSource = null;
    }
    const es = new EventSource('/api/events?role=client');
    eventSource = es;

    es.addEventListener('products_updated', (e) => {
      const prevMap = new Map(state.products.map((p) => [p.id, p]));
      const nextProducts = JSON.parse(e.data);
      const nextMap = new Map(nextProducts.map((p) => [p.id, p]));

      let cartChanged = false;
      const messages = [];
      state.cart = state.cart.filter((item) => {
        const nextProd = nextMap.get(item.productId);
        const prevProd = prevMap.get(item.productId);
        if (!nextProd || !nextProd.active || nextProd.stock <= 0) {
          cartChanged = true;
          if (prevProd) messages.push(`"${prevProd.name}" ya no está disponible.`);
          return false;
        }
        if (prevProd && prevProd.price !== nextProd.price) {
          messages.push(`"${nextProd.name}" cambió de ${U.money(prevProd.price)} a ${U.money(nextProd.price)}.`);
          cartChanged = true;
        }
        if (item.qty > nextProd.stock) {
          item.qty = nextProd.stock;
          cartChanged = true;
        }
        return true;
      });
      if (cartChanged) saveJson('erika_cart', state.cart);

      state.products = nextProducts;
      if (state.category !== 'Todos' && !state.products.some((p) => p.category === state.category)) {
        state.category = 'Todos';
      }
      renderAll();
      if (!document.getElementById('cart-drawer').classList.contains('hidden')) {
        renderCartDrawer();
      }
      if (messages.length > 0) {
        U.showToast('Menú actualizado por Delicias Erika', messages.join(' '), 'warning');
      }
    });
    es.addEventListener('settings_updated', (e) => {
      state.settings = JSON.parse(e.data);
      renderAll();
      setupGoogleSignIn();
    });
    es.addEventListener('order_created', (e) => {
      if (!state.user) return;
      const order = JSON.parse(e.data);
      if (!state.orders.some((o) => o.id === order.id)) {
        state.orders.unshift(order);
        renderAll();
      }
    });
    es.addEventListener('order_updated', (e) => {
      if (!state.user) return;
      const updated = JSON.parse(e.data);
      const idx = state.orders.findIndex((o) => o.id === updated.id);
      if (idx >= 0) state.orders[idx] = updated;
      else state.orders.unshift(updated);
      renderOrders();
      renderBadges();
    });
    es.addEventListener('sale_created', (e) => {
      if (!state.user) return;
      const sale = JSON.parse(e.data);
      if (!state.sales.some((s) => s.id === sale.id)) state.sales.unshift(sale);
      renderOrders();
    });
    es.addEventListener('notification', (e) => {
      if (!state.user) return;
      const notif = JSON.parse(e.data);
      if (notif.audience !== 'client') return;
      state.notifications.unshift(notif);
      renderBadges();
      const variant = notif.type === 'order_accepted' ? 'success' : notif.type === 'order_rejected' ? 'danger' : 'default';
      U.showToast(notif.title, notif.message, variant);
      U.playChime('client');
      U.notifyBrowser(notif.title, notif.message);
    });
    es.addEventListener('reset', () => bootstrap());
  }

  // ==================== EVENT BINDINGS ====================
  document.getElementById('tab-menu').onclick = () => switchTab('menu');
  document.getElementById('tab-orders').onclick = () => switchTab('orders');
  document.getElementById('c-search').oninput = (e) => {
    state.search = e.target.value;
    renderMenu();
  };
  document.getElementById('floating-cart').onclick = () => {
    renderCartDrawer();
    document.getElementById('cart-drawer').classList.remove('hidden');
  };
  document.getElementById('close-cart').onclick = () =>
    document.getElementById('cart-drawer').classList.add('hidden');
  document.getElementById('cart-drawer').onclick = (e) => {
    if (e.target.id === 'cart-drawer') e.currentTarget.classList.add('hidden');
  };
  document.getElementById('btn-submit-order').onclick = submitOrder;

  // Auth triggers
  document.getElementById('btn-open-auth').onclick = () => openAuthModal('login');
  document.getElementById('banner-btn-login').onclick = () => openAuthModal('login');
  document.getElementById('banner-btn-register').onclick = () => openAuthModal('register');
  document.getElementById('btn-open-account').onclick = openAccountModal;
  document.getElementById('close-auth').onclick = closeAuthModal;
  document.getElementById('auth-modal').onclick = (e) => {
    if (e.target.id === 'auth-modal') closeAuthModal();
  };
  document.getElementById('auth-tab-login').onclick = () => setAuthTab('login');
  document.getElementById('auth-tab-register').onclick = () => setAuthTab('register');
  document.getElementById('google-btn-info').onclick = () => {
    U.showToast(
      'Google Sign-In pendiente',
      'El administrador debe configurar GOOGLE_CLIENT_ID en Render o en Configuración para activar Google.',
      'warning'
    );
  };

  document.getElementById('reg-password').oninput = () =>
    renderPasswordStrengthBar('reg-password', 'reg-strength');

  document.querySelectorAll('[data-toggle-pwd]').forEach((btn) => {
    btn.onclick = () => {
      const inp = document.getElementById(btn.dataset.togglePwd);
      if (!inp) return;
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      btn.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
    };
  });

  // Login submit
  document.getElementById('login-form').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('login-error');
    const btn = document.getElementById('btn-login-submit');
    errEl.classList.add('hidden');
    btn.disabled = true;
    try {
      const data = await U.api('/api/auth/login', {
        method: 'POST',
        body: {
          identifier: document.getElementById('login-identifier').value.trim(),
          password: document.getElementById('login-password').value,
        },
      });
      document.getElementById('login-password').value = '';
      await onAuthSuccess(data);
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  };

  // Register submit
  document.getElementById('register-form').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('register-error');
    const btn = document.getElementById('btn-register-submit');
    errEl.classList.add('hidden');

    const pwd = document.getElementById('reg-password').value;
    const confirm = document.getElementById('reg-password-confirm').value;
    if (pwd !== confirm) {
      errEl.textContent = 'Las contraseñas no coinciden.';
      errEl.classList.remove('hidden');
      return;
    }

    btn.disabled = true;
    try {
      const data = await U.api('/api/auth/register', {
        method: 'POST',
        body: {
          username: document.getElementById('reg-username').value.trim(),
          email: document.getElementById('reg-email').value.trim(),
          fullName: document.getElementById('reg-name').value.trim(),
          phone: document.getElementById('reg-phone').value.trim(),
          password: pwd,
        },
      });
      document.getElementById('reg-password').value = '';
      document.getElementById('reg-password-confirm').value = '';
      await onAuthSuccess(data, '¡Cuenta creada con éxito!');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  };

  // Account modal bindings
  const closeAccount = () => document.getElementById('account-modal').classList.add('hidden');
  document.getElementById('close-account').onclick = closeAccount;
  document.getElementById('ok-account').onclick = closeAccount;
  document.getElementById('account-modal').onclick = (e) => {
    if (e.target.id === 'account-modal') closeAccount();
  };

  document.getElementById('profile-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await U.api('/api/auth/profile', {
        method: 'PATCH',
        body: {
          username: document.getElementById('acc-username').value.trim(),
          fullName: document.getElementById('acc-name').value.trim(),
          phone: document.getElementById('acc-phone').value.trim(),
          address: document.getElementById('acc-address').value.trim(),
          references: document.getElementById('acc-refs').value.trim(),
        },
      });
      state.user = data.user;
      syncProfileFromUser(state.user);
      renderAuthHeader();
      document.getElementById('acc-display-name').textContent = state.user.fullName || state.user.username;
      document.getElementById('acc-display-meta').textContent = `@${state.user.username} · ${state.user.email}`;
      U.showToast('Datos guardados', 'Tu perfil se usará en tus próximos pedidos.', 'success');
    } catch (err) {
      U.showToast('No se pudo actualizar', err.message, 'danger');
    }
  };

  document.getElementById('client-pwd-form').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('acc-pwd-error');
    errEl.classList.add('hidden');
    const newPassword = document.getElementById('acc-new-pwd').value;
    const confirm = document.getElementById('acc-new-pwd-confirm').value;
    if (newPassword !== confirm) {
      errEl.textContent = 'Las contraseñas no coinciden.';
      errEl.classList.remove('hidden');
      return;
    }
    try {
      const data = await U.api('/api/auth/change-password', {
        method: 'POST',
        body: {
          currentPassword: document.getElementById('acc-cur-pwd').value,
          newPassword,
        },
      });
      state.user = data.user;
      openAccountModal();
      U.showToast('Contraseña actualizada', 'Ya puedes usar tu nueva contraseña.', 'success');
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  };

  document.getElementById('btn-client-logout').onclick = async () => {
    try {
      await U.api('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    U.clearClientToken();
    state.user = null;
    state.orders = [];
    state.sales = [];
    state.notifications = [];
    closeAccount();
    renderAll();
    connectEvents();
    U.showToast('Sesión cerrada', 'Hasta pronto.', 'default');
  };

  // Notifications
  document.getElementById('btn-notifications').onclick = () => {
    if (!state.user) {
      openAuthModal('login', 'Inicia sesión para revisar las notificaciones de tus pedidos.');
      return;
    }
    renderNotificationsModal();
    document.getElementById('notif-modal').classList.remove('hidden');
  };
  const closeNotif = () => document.getElementById('notif-modal').classList.add('hidden');
  document.getElementById('close-notif').onclick = closeNotif;
  document.getElementById('ok-notif').onclick = closeNotif;
  document.getElementById('btn-mark-notif-read').onclick = async () => {
    if (!state.user) return;
    await U.api('/api/notifications/read-all', { method: 'POST', body: { audience: 'client' } });
    state.notifications.forEach((n) => (n.read = true));
    renderBadges();
    renderNotificationsModal();
  };

  document.getElementById('btn-enable-browser-notif').onclick = async () => {
    if (!('Notification' in window)) {
      U.showToast('No compatible', 'Tu navegador no soporta alertas push locales.', 'warning');
      return;
    }
    const perm = await Notification.requestPermission();
    U.showToast(
      perm === 'granted' ? 'Alertas activadas' : 'Permiso no concedido',
      perm === 'granted' ? 'Recibirás aviso cuando Delicias Erika acepte tu pedido.' : 'Puedes ver tus avisos en la campana.',
      perm === 'granted' ? 'success' : 'warning'
    );
  };

  const closeTicket = () => document.getElementById('ticket-modal').classList.add('hidden');
  document.getElementById('close-ticket').onclick = closeTicket;
  document.getElementById('ok-ticket').onclick = closeTicket;
  document.getElementById('btn-print-ticket').onclick = () => window.print();

  bootstrap().then(() => connectEvents());
})();
