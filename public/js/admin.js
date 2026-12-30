'use strict';

(function () {
  const U = window.ErikaUtils;
  U.registerSW();

  const SECTION_INFO = {
    orders: { title: 'Pedidos en vivo', sub: 'Revisa pedidos entrantes, acepta, asigna envío a domicilio y notifica al cliente.' },
    pos: { title: 'Punto de venta (POS)', sub: 'Cobra en efectivo o tarjeta, calcula el cambio automático y genera tickets.' },
    inventory: { title: 'Inventario y menú', sub: 'Controla existencias, alertas de stock bajo, precios y costos.' },
    purchases: { title: 'Compras y abastecimiento', sub: 'Registra entradas de mercancía para sumar automáticamente al inventario.' },
    sales: { title: 'Tickets y corte del día', sub: 'Reimprime tickets y consulta los totales de efectivo, tarjeta y ganancias.' },
    clients: { title: 'Clientes registrados', sub: 'Consulta las cuentas de clientes, método de acceso e historial de pedidos.' },
    settings: { title: 'Configuración y seguridad', sub: 'Actualiza tu contraseña de administrador, datos de ticket y Google Sign-In.' },
  };

  let adminEventSource = null;

  const state = {
    settings: {},
    admin: {},
    products: [],
    orders: [],
    sales: [],
    purchases: [],
    clients: [],
    notifications: [],
    summary: {},
    storage: null,
    section: 'orders',
    orderFilter: 'all',
    posCategory: 'Todos',
    posSearch: '',
    posCart: [],
    posPaymentMethod: 'efectivo',
    posReceived: '',
    posCardRef: '',
    posClientName: 'Cliente Mostrador',
    invSearch: '',
    invLowOnly: false,
    salesSearch: '',
    salesMethod: 'all',
    clientsSearch: '',
    activeTicket: null,
    activeOrderId: null,
    checkoutMethod: 'efectivo',
    checkoutReceived: '',
    checkoutCardRef: '',
  };

  const openModal = (id) => document.getElementById(id).classList.remove('hidden');
  const closeModal = (id) => document.getElementById(id).classList.add('hidden');

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.onclick = () => closeModal(btn.dataset.close);
  });
  document.querySelectorAll('.modal-backdrop').forEach((bd) => {
    bd.addEventListener('click', (e) => {
      if (e.target === bd) bd.classList.add('hidden');
    });
  });

  // Admin Login Authentication
  async function initAuth() {
    const toggleBtn = document.getElementById('toggle-admin-login-pwd');
    if (toggleBtn) {
      toggleBtn.onclick = () => {
        const inp = document.getElementById('pin-input');
        inp.type = inp.type === 'password' ? 'text' : 'password';
      };
    }

    document.getElementById('pin-form').onsubmit = async (e) => {
      e.preventDefault();
      const identifier = document.getElementById('admin-user-input').value.trim();
      const password = document.getElementById('pin-input').value;
      const errEl = document.getElementById('pin-error');
      const btn = document.getElementById('btn-admin-login');
      errEl.classList.add('hidden');
      btn.disabled = true;
      try {
        const res = await U.api('/api/admin/login', {
          method: 'POST',
          body: { identifier, password },
        });
        U.setAdminToken(res.token);
        state.admin = res.admin || {};
        document.getElementById('pin-input').value = '';
        showShell();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      } finally {
        btn.disabled = false;
      }
    };

    try {
      const me = await U.api('/api/admin/me');
      state.admin = me.admin || {};
      showShell();
    } catch {
      U.clearAdminToken();
    }
  }

  function forcePinScreen() {
    U.clearAdminToken();
    if (adminEventSource) {
      try { adminEventSource.close(); } catch {}
      adminEventSource = null;
    }
    document.getElementById('admin-shell').classList.add('hidden');
    document.getElementById('pin-screen').classList.remove('hidden');
  }

  function showShell() {
    document.getElementById('pin-screen').classList.add('hidden');
    document.getElementById('admin-shell').classList.remove('hidden');
    bootstrap();
    connectEvents();
  }

  async function loadClients() {
    try {
      state.clients = await U.api('/api/admin/clients');
      renderClients();
    } catch (err) {
      if (err.status === 401) forcePinScreen();
    }
  }

  async function bootstrap() {
    try {
      const data = await U.api('/api/bootstrap?role=admin');
      state.settings = data.settings;
      state.admin = data.admin || state.admin || {};
      state.products = data.products;
      state.orders = data.orders;
      state.sales = data.sales || [];
      state.purchases = data.purchases || [];
      state.notifications = data.notifications || [];
      state.summary = data.summary || {};
      state.storage = data.storage || null;
      renderAll();
      loadClients();
    } catch (err) {
      if (err.status === 401) {
        forcePinScreen();
        return;
      }
      U.showToast('Error al cargar', err.message, 'danger');
    }
  }

  function renderAll() {
    renderHeaderAndBadges();
    renderOrders();
    renderPos();
    renderInventory();
    renderPurchases();
    renderSales();
    renderClients();
    renderSettings();
  }

  function renderHeaderAndBadges() {
    const dot = document.getElementById('a-store-dot');
    const lbl = document.getElementById('a-store-label');
    dot.classList.toggle('closed', !state.settings.storeOpen);
    lbl.textContent = state.settings.storeOpen ? 'Tienda abierta' : 'Tienda cerrada';

    const banner = document.getElementById('default-pwd-banner');
    if (banner) {
      banner.classList.toggle('hidden', !state.admin.usingDefaultPassword);
    }

    const pendingCount = state.orders.filter((o) => o.status === 'pending').length;
    ['side-pending-badge', 'mob-pending-badge'].forEach((id) => {
      const el = document.getElementById(id);
      el.textContent = pendingCount;
      el.classList.toggle('hidden', pendingCount === 0);
    });

    const lowCount = state.products.filter((p) => p.active && p.stock <= p.minStock).length;
    const stockBadge = document.getElementById('side-stock-badge');
    stockBadge.textContent = lowCount;
    stockBadge.classList.toggle('hidden', lowCount === 0);

    const clientsCount = Number(state.summary.totalClients ?? state.clients.length ?? 0);
    const cBadge = document.getElementById('side-clients-badge');
    if (cBadge) {
      cBadge.textContent = clientsCount;
      cBadge.classList.toggle('hidden', clientsCount === 0);
    }

    const unread = state.notifications.filter((n) => !n.read).length;
    const nBadge = document.getElementById('a-notif-badge');
    nBadge.textContent = unread;
    nBadge.classList.toggle('hidden', unread === 0);
  }

  function switchSection(sec) {
    state.section = sec;
    Object.keys(SECTION_INFO).forEach((k) => {
      document.getElementById(`sec-${k}`).classList.toggle('hidden', k !== sec);
    });
    document.querySelectorAll('[data-section]').forEach((b) => {
      b.classList.toggle('active', b.dataset.section === sec);
    });
    document.getElementById('admin-page-title').textContent = SECTION_INFO[sec].title;
    document.getElementById('admin-page-sub').textContent = SECTION_INFO[sec].sub;
    if (sec === 'clients') loadClients();
  }

  document.querySelectorAll('[data-section]').forEach((btn) => {
    btn.onclick = () => switchSection(btn.dataset.section);
  });
  const goSecBtn = document.getElementById('btn-go-security');
  if (goSecBtn) {
    goSecBtn.onclick = () => {
      switchSection('settings');
      setTimeout(() => document.getElementById('adm-cur-pwd')?.focus(), 100);
    };
  }
  const openClientsBtn = document.getElementById('btn-settings-open-clients');
  if (openClientsBtn) {
    openClientsBtn.onclick = () => switchSection('clients');
  }

  // ==================== ORDERS ====================
  function renderOrders() {
    const s = state.summary;
    const pending = state.orders.filter((o) => o.status === 'pending').length;
    const active = state.orders.filter((o) => ['accepted', 'preparing', 'ready', 'on_the_way'].includes(o.status)).length;
    const lowStock = state.products.filter((p) => p.active && p.stock <= p.minStock).length;

    document.getElementById('orders-kpis').innerHTML = `
      <div class="card kpi-card">
        <span class="kpi-label">Pendientes de aprobar</span>
        <span class="kpi-value" style="color:${pending > 0 ? 'var(--warning)' : 'var(--espresso)'};">${pending}</span>
        <span class="kpi-sub">Esperando confirmación / envío</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">En curso</span>
        <span class="kpi-value">${active}</span>
        <span class="kpi-sub">En preparación o en camino</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">Ventas hoy</span>
        <span class="kpi-value">${U.money(s.totalRevenue || 0)}</span>
        <span class="kpi-sub">${s.salesCount || 0} ticket(s) emitidos</span>
      </div>
      <div class="card kpi-card">
        <span class="kpi-label">Alertas stock bajo</span>
        <span class="kpi-value" style="color:${lowStock > 0 ? 'var(--danger)' : 'var(--success)'};">${lowStock}</span>
        <span class="kpi-sub">Productos debajo del mínimo</span>
      </div>
    `;

    const filters = [
      { id: 'all', label: `Todos (${state.orders.length})` },
      { id: 'pending', label: `Pendientes (${pending})` },
      { id: 'active', label: `En curso (${active})` },
      { id: 'delivered', label: 'Entregados' },
      { id: 'rejected', label: 'Rechazados' },
    ];
    const fWrap = document.getElementById('orders-filters');
    fWrap.innerHTML = filters
      .map((f) => `<button class="pill-tab ${state.orderFilter === f.id ? 'active' : ''}" data-f="${f.id}">${f.label}</button>`)
      .join('');
    fWrap.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        state.orderFilter = b.dataset.f;
        renderOrders();
      };
    });

    const list = state.orders.filter((o) => {
      if (state.orderFilter === 'pending') return o.status === 'pending';
      if (state.orderFilter === 'active') return ['accepted', 'preparing', 'ready', 'on_the_way'].includes(o.status);
      if (state.orderFilter === 'delivered') return o.status === 'delivered';
      if (state.orderFilter === 'rejected') return o.status === 'rejected';
      return true;
    });

    const grid = document.getElementById('admin-orders-grid');
    if (list.length === 0) {
      grid.innerHTML = `<div class="empty-state card" style="grid-column:1/-1;">
        <strong>No hay pedidos en esta vista</strong>
        <p class="muted">Cuando un cliente realice un pedido aparecerá aquí al instante.</p>
      </div>`;
      return;
    }

    grid.innerHTML = list
      .map((o) => {
        const meta = U.statusMeta(o.status);
        const itemsHtml = o.items
          .map(
            (it) => `<div class="order-item-row">
              <span><strong>${it.qty}x</strong> ${U.escapeHtml(it.name)}${
              it.note ? ` <em class="muted">(${U.escapeHtml(it.note)})</em>` : ''
            }</span>
              <span class="tabular">${U.money(it.price * it.qty)}</span>
            </div>`
          )
          .join('');

        let actions = '';
        if (o.status === 'pending') {
          actions = `
            <button class="btn btn-danger btn-sm" data-reject="${o.id}">Rechazar</button>
            <button class="btn btn-success btn-sm" data-accept="${o.id}">
              ${o.type === 'delivery' ? 'Aceptar y asignar envío' : 'Aceptar pedido'}
            </button>
          `;
        } else if (o.status !== 'rejected') {
          if (o.status === 'accepted') {
            actions += `<button class="btn btn-secondary btn-sm" data-status="${o.id}|preparing">En preparación</button>`;
          } else if (o.status === 'preparing') {
            const next = o.type === 'delivery' ? 'on_the_way' : 'ready';
            const nextLbl = o.type === 'delivery' ? 'Enviar / En camino' : 'Marcar listo';
            actions += `<button class="btn btn-secondary btn-sm" data-status="${o.id}|${next}">${nextLbl}</button>`;
          } else if (o.status === 'ready' || o.status === 'on_the_way') {
            actions += `<button class="btn btn-secondary btn-sm" data-status="${o.id}|delivered">Marcar entregado</button>`;
          }

          if (!o.paid) {
            actions += `<button class="btn btn-primary btn-sm" data-checkout="${o.id}">Cobrar / Ticket</button>`;
          } else {
            actions += `<button class="btn btn-secondary btn-sm" data-view-sale="${o.saleId}">Ver ticket</button>`;
          }
        }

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

          <div style="font-size:13.5px;display:flex;flex-direction:column;gap:2px;">
            <div>
              <strong>${U.escapeHtml(o.clientName)}</strong>
              ${o.clientUsername ? `<span class="badge badge-info" style="font-size:11px;padding:1px 7px;margin-left:4px;">@${U.escapeHtml(o.clientUsername)}</span>` : ''}
              · <span class="muted">${U.escapeHtml(o.clientPhone)}</span>
            </div>
            ${o.clientEmail ? `<div class="muted" style="font-size:12px;">${U.escapeHtml(o.clientEmail)}</div>` : ''}
            ${
              o.type === 'delivery' && o.address
                ? `<div class="muted"><strong>Dirección:</strong> ${U.escapeHtml(o.address)}${
                    o.references ? ` (${U.escapeHtml(o.references)})` : ''
                  }</div>`
                : ''
            }
            <div class="muted">Pago preferido: <strong>${o.paymentPreference === 'tarjeta' ? 'Tarjeta' : 'Efectivo'}</strong></div>
            ${o.notes ? `<div class="muted"><em>Nota: ${U.escapeHtml(o.notes)}</em></div>` : ''}
          </div>

          <div class="order-items-list">${itemsHtml}</div>

          <div class="row-between" style="font-size:14px;">
            <span class="muted">
              Subtotal: <span class="tabular">${U.money(o.subtotal)}</span>
              ${o.deliveryFee > 0 ? ` + Envío: <span class="tabular">${U.money(o.deliveryFee)}</span>` : ''}
            </span>
            <strong class="tabular" style="font-size:16px;color:var(--espresso);">
              ${U.moneyMXN(o.total)}
            </strong>
          </div>

          ${
            o.status === 'rejected'
              ? `<div class="muted" style="color:var(--danger);">Motivo: ${U.escapeHtml(o.rejectionReason)}</div>`
              : `<div class="row-gap" style="justify-content:flex-end;margin-top:2px;">${actions}</div>`
          }
        </article>`;
      })
      .join('');

    grid.querySelectorAll('[data-accept]').forEach((b) => (b.onclick = () => openAcceptModal(b.dataset.accept)));
    grid.querySelectorAll('[data-reject]').forEach((b) => (b.onclick = () => openRejectModal(b.dataset.reject)));
    grid.querySelectorAll('[data-checkout]').forEach((b) => (b.onclick = () => openCheckoutModal(b.dataset.checkout)));
    grid.querySelectorAll('[data-view-sale]').forEach((b) => {
      b.onclick = () => {
        const sale = state.sales.find((s) => s.id === b.dataset.viewSale);
        if (sale) openTicketModal(sale);
      };
    });
    grid.querySelectorAll('[data-status]').forEach((b) => {
      b.onclick = async () => {
        const [id, status] = b.dataset.status.split('|');
        try {
          const updated = await U.api(`/api/orders/${id}/status`, { method: 'POST', body: { status } });
          upsertOrder(updated);
          renderOrders();
          U.showToast(`Pedido ${updated.folio} actualizado`, `Notificación enviada al cliente.`, 'success');
        } catch (err) {
          U.showToast('Error', err.message, 'danger');
        }
      };
    });
  }

  function upsertOrder(updated) {
    const idx = state.orders.findIndex((o) => o.id === updated.id);
    if (idx >= 0) state.orders[idx] = updated;
    else state.orders.unshift(updated);
  }

  function openAcceptModal(orderId) {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;
    state.activeOrderId = orderId;
    const isDel = order.type === 'delivery';
    const defaultFee = isDel ? Number(state.settings.defaultDeliveryFee ?? 30) : 0;
    document.getElementById('accept-modal-title').textContent = `Aceptar ${order.folio}`;
    document.getElementById('accept-modal-body').innerHTML = `
      <div class="order-items-list">
        <div><strong>Cliente:</strong> ${U.escapeHtml(order.clientName)} (${U.escapeHtml(order.clientPhone)})</div>
        ${isDel ? `<div><strong>Dirección:</strong> ${U.escapeHtml(order.address)}</div>` : '<div><strong>Modalidad:</strong> Recoger en tienda</div>'}
        <div class="divider"></div>
        ${order.items
          .map((it) => `<div class="order-item-row"><span>${it.qty}x ${U.escapeHtml(it.name)}</span><span class="tabular">${U.money(it.price * it.qty)}</span></div>`)
          .join('')}
      </div>
      ${
        isDel
          ? `<div class="field">
               <label for="acc-fee">Costo de envío ($ MXN)</label>
               <input class="input tabular" id="acc-fee" type="number" min="0" step="1" value="${defaultFee}" />
               <div class="quick-bills" style="margin-top:4px;">
                 ${[0, 25, 30, 40, 50].map((v) => `<button type="button" class="btn btn-secondary btn-sm" data-fee="${v}">${v === 0 ? 'Gratis' : `$${v}`}</button>`).join('')}
               </div>
             </div>`
          : ''
      }
      <div class="field">
        <label for="acc-eta">Tiempo estimado de entrega / preparación</label>
        <input class="input" id="acc-eta" value="${isDel ? '30–45 min' : '15–20 min'}" />
      </div>
      <div class="change-display">
        <span>Total final a notificar al cliente:</span>
        <span class="tabular" id="acc-total-preview">${U.moneyMXN(order.subtotal + defaultFee)}</span>
      </div>
      <p class="muted" style="font-size:12.5px;">Al aceptar, se descontará el inventario automáticamente y el cliente recibirá una notificación con el total${isDel ? ' más envío' : ''}.</p>
    `;

    if (isDel) {
      const feeInput = document.getElementById('acc-fee');
      const preview = document.getElementById('acc-total-preview');
      const updatePreview = () => {
        const fee = Math.max(0, Number(feeInput.value || 0));
        preview.textContent = U.moneyMXN(order.subtotal + fee);
      };
      feeInput.oninput = updatePreview;
      document.querySelectorAll('[data-fee]').forEach((b) => {
        b.onclick = () => {
          feeInput.value = b.dataset.fee;
          updatePreview();
        };
      });
    }
    openModal('accept-modal');
  }

  document.getElementById('btn-confirm-accept').onclick = async () => {
    const order = state.orders.find((o) => o.id === state.activeOrderId);
    if (!order) return;
    const feeEl = document.getElementById('acc-fee');
    const deliveryFee = feeEl ? Number(feeEl.value || 0) : 0;
    const estimatedTime = document.getElementById('acc-eta').value.trim();
    try {
      const updated = await U.api(`/api/orders/${order.id}/accept`, {
        method: 'POST',
        body: { deliveryFee, estimatedTime },
      });
      upsertOrder(updated);
      closeModal('accept-modal');
      U.showToast(`Pedido ${updated.folio} aceptado`, `Cliente notificado. Total: ${U.moneyMXN(updated.total)}`, 'success');
      await bootstrap();
    } catch (err) {
      U.showToast('Error al aceptar', err.message, 'danger');
    }
  };

  function openRejectModal(orderId) {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;
    state.activeOrderId = orderId;
    document.getElementById('reject-order-info').textContent = `Pedido ${order.folio} de ${order.clientName} (${U.moneyMXN(order.subtotal)}).`;
    document.getElementById('reject-reason').value = '';
    openModal('reject-modal');
  }

  document.getElementById('btn-confirm-reject').onclick = async () => {
    if (!state.activeOrderId) return;
    const reason = document.getElementById('reject-reason').value.trim();
    try {
      const updated = await U.api(`/api/orders/${state.activeOrderId}/reject`, {
        method: 'POST',
        body: { reason: reason || 'Por el momento no podemos surtir este pedido.' },
      });
      upsertOrder(updated);
      closeModal('reject-modal');
      U.showToast(`Pedido ${updated.folio} rechazado`, 'Se envió notificación al cliente.', 'warning');
      renderOrders();
      renderHeaderAndBadges();
    } catch (err) {
      U.showToast('Error', err.message, 'danger');
    }
  };

  // Checkout Modal (for accepted client orders)
  function openCheckoutModal(orderId) {
    const order = state.orders.find((o) => o.id === orderId);
    if (!order) return;
    state.activeOrderId = orderId;
    state.checkoutMethod = order.paymentPreference === 'tarjeta' ? 'tarjeta' : 'efectivo';
    state.checkoutReceived = String(order.total);
    state.checkoutCardRef = '';
    renderCheckoutModalBody(order);
    openModal('checkout-modal');
  }

  function renderCheckoutModalBody(order) {
    const body = document.getElementById('checkout-modal-body');
    const received = Number(state.checkoutReceived || 0);
    const diff = Math.round((received - order.total) * 100) / 100;
    const isShort = state.checkoutMethod === 'efectivo' && diff < 0;

    body.innerHTML = `
      <div class="order-items-list">
        <div class="row-between"><strong>${U.escapeHtml(order.folio)} — ${U.escapeHtml(order.clientName)}</strong><span>${order.type === 'delivery' ? 'Domicilio' : 'Tienda'}</span></div>
        <div class="row-between"><span>Subtotal:</span><span class="tabular">${U.money(order.subtotal)}</span></div>
        ${order.deliveryFee > 0 ? `<div class="row-between"><span>Envío:</span><span class="tabular">${U.money(order.deliveryFee)}</span></div>` : ''}
        <div class="row-between" style="font-size:16px;font-weight:700;"><span>Total a cobrar:</span><span class="tabular">${U.moneyMXN(order.total)}</span></div>
      </div>

      <div class="field">
        <label>Método de pago</label>
        <div class="pay-toggle">
          <button type="button" class="pay-option ${state.checkoutMethod === 'efectivo' ? 'active' : ''}" id="chk-cash">Efectivo</button>
          <button type="button" class="pay-option ${state.checkoutMethod === 'tarjeta' ? 'active' : ''}" id="chk-card">Tarjeta</button>
        </div>
      </div>

      ${
        state.checkoutMethod === 'efectivo'
          ? `<div class="field">
               <label for="chk-received">Efectivo recibido ($ MXN)</label>
               <input class="input tabular" id="chk-received" type="number" min="0" step="0.5" value="${U.escapeHtml(state.checkoutReceived)}" />
               <div class="quick-bills" style="margin-top:4px;">
                 <button type="button" class="btn btn-secondary btn-sm" data-cbill="${order.total}">Exacto</button>
                 ${[100, 200, 500].map((v) => `<button type="button" class="btn btn-secondary btn-sm" data-cbill="${v}">$${v}</button>`).join('')}
               </div>
             </div>
             <div class="change-display ${isShort ? 'short' : ''}" id="chk-change-box">
               <span>${isShort ? 'Falta:' : 'Cambio a devolver:'}</span>
               <span class="tabular">${U.moneyMXN(Math.abs(diff))}</span>
             </div>`
          : `<div class="field">
               <label for="chk-ref">Referencia / últimos 4 dígitos (opcional)</label>
               <input class="input" id="chk-ref" placeholder="Ej. Terminal **** 4821" value="${U.escapeHtml(state.checkoutCardRef)}" />
             </div>`
      }
      <label class="row-gap" style="cursor:pointer;font-size:13.5px;">
        <input type="checkbox" id="chk-mark-delivered" checked /> Marcar pedido como entregado al cobrar
      </label>
    `;

    document.getElementById('chk-cash').onclick = () => {
      state.checkoutMethod = 'efectivo';
      renderCheckoutModalBody(order);
    };
    document.getElementById('chk-card').onclick = () => {
      state.checkoutMethod = 'tarjeta';
      renderCheckoutModalBody(order);
    };

    const recInp = document.getElementById('chk-received');
    if (recInp) {
      recInp.oninput = () => {
        state.checkoutReceived = recInp.value;
        const d = Math.round((Number(recInp.value || 0) - order.total) * 100) / 100;
        const box = document.getElementById('chk-change-box');
        box.classList.toggle('short', d < 0);
        box.innerHTML = `<span>${d < 0 ? 'Falta:' : 'Cambio a devolver:'}</span><span class="tabular">${U.moneyMXN(Math.abs(d))}</span>`;
      };
      body.querySelectorAll('[data-cbill]').forEach((b) => {
        b.onclick = () => {
          state.checkoutReceived = b.dataset.cbill;
          renderCheckoutModalBody(order);
        };
      });
    }
    const refInp = document.getElementById('chk-ref');
    if (refInp) refInp.oninput = () => (state.checkoutCardRef = refInp.value);
  }

  document.getElementById('btn-confirm-checkout').onclick = async () => {
    const order = state.orders.find((o) => o.id === state.activeOrderId);
    if (!order) return;
    try {
      const res = await U.api(`/api/orders/${order.id}/checkout`, {
        method: 'POST',
        body: {
          paymentMethod: state.checkoutMethod,
          amountReceived: state.checkoutMethod === 'efectivo' ? Number(state.checkoutReceived || 0) : order.total,
          cardRef: state.checkoutCardRef,
          markDelivered: document.getElementById('chk-mark-delivered').checked,
        },
      });
      closeModal('checkout-modal');
      await bootstrap();
      openTicketModal(res.sale);
      U.showToast(`Ticket ${res.sale.folio} generado`, `Cambio: ${U.moneyMXN(res.sale.changeGiven)}`, 'success');
    } catch (err) {
      U.showToast('Revisa el cobro', err.message, 'danger');
    }
  };

  // ==================== POS ====================
  function posCartSubtotal() {
    return state.posCart.reduce((sum, c) => {
      const p = state.products.find((x) => x.id === c.productId);
      return sum + (p ? p.price * c.qty : 0);
    }, 0);
  }

  function addPosItem(productId) {
    const prod = state.products.find((p) => p.id === productId);
    if (!prod || prod.stock <= 0) return;
    const existing = state.posCart.find((c) => c.productId === productId);
    if (existing) {
      if (existing.qty >= prod.stock) {
        U.showToast('Stock máximo', `Solo hay ${prod.stock} disponible(s).`, 'warning');
        return;
      }
      existing.qty += 1;
    } else {
      state.posCart.push({ productId, qty: 1 });
    }
    renderPosCart();
  }

  function updatePosQty(productId, delta) {
    const idx = state.posCart.findIndex((c) => c.productId === productId);
    if (idx === -1) return;
    const prod = state.products.find((p) => p.id === productId);
    const next = state.posCart[idx].qty + delta;
    if (next <= 0) state.posCart.splice(idx, 1);
    else if (prod && next > prod.stock) {
      U.showToast('Stock máximo', `Solo hay ${prod.stock} disponible(s).`, 'warning');
      return;
    } else state.posCart[idx].qty = next;
    renderPosCart();
  }

  function renderPos() {
    const cats = ['Todos', ...new Set(state.products.map((p) => p.category))];
    const catWrap = document.getElementById('pos-categories');
    catWrap.innerHTML = cats
      .map((c) => `<button class="pill-tab ${state.posCategory === c ? 'active' : ''}" data-pc="${U.escapeHtml(c)}">${U.escapeHtml(c)}</button>`)
      .join('');
    catWrap.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        state.posCategory = b.dataset.pc;
        renderPos();
      };
    });

    const q = state.posSearch.trim().toLowerCase();
    const list = state.products.filter((p) => {
      if (state.posCategory !== 'Todos' && p.category !== state.posCategory) return false;
      if (q && !`${p.name} ${p.category}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const grid = document.getElementById('pos-products');
    grid.innerHTML = list
      .map(
        (p) => `
      <button class="pos-item" data-pos-add="${p.id}" ${p.stock <= 0 ? 'disabled' : ''}>
        <img src="${U.escapeHtml(p.image)}" alt="${U.escapeHtml(p.name)}" />
        <div class="pos-item-body">
          <div class="pos-item-name">${U.escapeHtml(p.name)}</div>
          <div class="pos-item-meta">
            <strong class="tabular" style="color:var(--espresso);font-size:14px;">${U.money(p.price)}</strong>
            <span style="color:${p.stock <= p.minStock ? 'var(--danger)' : 'inherit'};">Stock: ${p.stock}</span>
          </div>
        </div>
      </button>`
      )
      .join('');
    grid.querySelectorAll('[data-pos-add]').forEach((b) => (b.onclick = () => addPosItem(b.dataset.posAdd)));

    renderPosCart();
  }

  function renderPosCart() {
    const panel = document.getElementById('pos-cart-panel');
    const total = Math.round((posCartSubtotal() + Number.EPSILON) * 100) / 100;
    const rec = state.posReceived === '' ? 0 : Number(state.posReceived);
    const diff = Math.round((rec - total) * 100) / 100;
    const isShort = state.posPaymentMethod === 'efectivo' && state.posCart.length > 0 && state.posReceived !== '' && diff < 0;

    const itemsHtml =
      state.posCart.length === 0
        ? `<div class="empty-state" style="padding:26px 10px;"><p class="muted">Toca un producto para agregarlo a la venta.</p></div>`
        : state.posCart
            .map((c) => {
              const p = state.products.find((x) => x.id === c.productId);
              if (!p) return '';
              return `
              <div class="pos-cart-row">
                <div style="min-width:0;flex:1;">
                  <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${U.escapeHtml(p.name)}</div>
                  <div class="muted tabular" style="font-size:12px;">${U.money(p.price * c.qty)}</div>
                </div>
                <div class="qty-control">
                  <button class="qty-btn" data-pdec="${p.id}">−</button>
                  <span class="qty-val tabular">${c.qty}</span>
                  <button class="qty-btn" data-pinc="${p.id}">+</button>
                </div>
              </div>`;
            })
            .join('');

    panel.innerHTML = `
      <div class="row-between">
        <h2 style="font-size:20px;">Cuenta actual</h2>
        ${state.posCart.length > 0 ? `<button class="btn btn-ghost btn-sm" id="pos-clear">Vaciar</button>` : ''}
      </div>

      <div class="field">
        <label for="pos-client-name">Cliente</label>
        <input class="input" id="pos-client-name" style="padding:8px 11px;" value="${U.escapeHtml(state.posClientName)}" />
      </div>

      <div class="pos-cart-items">${itemsHtml}</div>

      <div class="divider"></div>
      <div class="row-between" style="font-size:18px;font-weight:700;">
        <span>Total</span>
        <span class="tabular" style="color:var(--espresso);">${U.moneyMXN(total)}</span>
      </div>

      <div class="field">
        <label>Forma de pago</label>
        <div class="pay-toggle">
          <button type="button" class="pay-option ${state.posPaymentMethod === 'efectivo' ? 'active' : ''}" id="pos-pay-cash">Efectivo</button>
          <button type="button" class="pay-option ${state.posPaymentMethod === 'tarjeta' ? 'active' : ''}" id="pos-pay-card">Tarjeta</button>
        </div>
      </div>

      ${
        state.posPaymentMethod === 'efectivo'
          ? `<div class="field">
               <label for="pos-received">Efectivo recibido ($ MXN)</label>
               <input class="input tabular" id="pos-received" type="number" min="0" step="0.5" placeholder="${total > 0 ? total.toFixed(2) : '0.00'}" value="${U.escapeHtml(state.posReceived)}" />
               <div class="quick-bills" style="margin-top:4px;">
                 <button type="button" class="btn btn-secondary btn-sm" data-bill="${total}" ${total === 0 ? 'disabled' : ''}>Exacto</button>
                 ${[50, 100, 200, 500].map((v) => `<button type="button" class="btn btn-secondary btn-sm" data-bill="${v}">$${v}</button>`).join('')}
               </div>
             </div>
             <div class="change-display ${isShort ? 'short' : ''}" id="pos-change-box">
               <span>${isShort ? 'Falta por cubrir:' : 'Cambio automático:'}</span>
               <span class="tabular">${state.posReceived === '' ? U.moneyMXN(0) : U.moneyMXN(Math.abs(diff))}</span>
             </div>`
          : `<div class="field">
               <label for="pos-card-ref">Referencia / últimos 4 dígitos (opcional)</label>
               <input class="input" id="pos-card-ref" placeholder="Ej. **** 9012" value="${U.escapeHtml(state.posCardRef)}" />
             </div>`
      }

      <button class="btn btn-primary btn-lg btn-block" id="btn-pos-complete" ${state.posCart.length === 0 || isShort ? 'disabled' : ''}>
        Cobrar y generar ticket
      </button>
    `;

    const clearBtn = document.getElementById('pos-clear');
    if (clearBtn) {
      clearBtn.onclick = () => {
        state.posCart = [];
        state.posReceived = '';
        renderPosCart();
      };
    }
    document.getElementById('pos-client-name').oninput = (e) => (state.posClientName = e.target.value);
    panel.querySelectorAll('[data-pinc]').forEach((b) => (b.onclick = () => updatePosQty(b.dataset.pinc, 1)));
    panel.querySelectorAll('[data-pdec]').forEach((b) => (b.onclick = () => updatePosQty(b.dataset.pdec, -1)));

    document.getElementById('pos-pay-cash').onclick = () => {
      state.posPaymentMethod = 'efectivo';
      renderPosCart();
    };
    document.getElementById('pos-pay-card').onclick = () => {
      state.posPaymentMethod = 'tarjeta';
      renderPosCart();
    };

    const recInp = document.getElementById('pos-received');
    if (recInp) {
      recInp.oninput = () => {
        state.posReceived = recInp.value;
        const val = recInp.value === '' ? 0 : Number(recInp.value);
        const d = Math.round((val - total) * 100) / 100;
        const short = recInp.value !== '' && d < 0;
        const box = document.getElementById('pos-change-box');
        box.classList.toggle('short', short);
        box.innerHTML = `<span>${short ? 'Falta por cubrir:' : 'Cambio automático:'}</span><span class="tabular">${
          recInp.value === '' ? U.moneyMXN(0) : U.moneyMXN(Math.abs(d))
        }</span>`;
        document.getElementById('btn-pos-complete').disabled = state.posCart.length === 0 || short;
      };
      panel.querySelectorAll('[data-bill]').forEach((b) => {
        b.onclick = () => {
          state.posReceived = String(b.dataset.bill);
          renderPosCart();
        };
      });
    }
    const cardRef = document.getElementById('pos-card-ref');
    if (cardRef) cardRef.oninput = () => (state.posCardRef = cardRef.value);

    document.getElementById('btn-pos-complete').onclick = async () => {
      try {
        const amountReceived =
          state.posPaymentMethod === 'efectivo'
            ? state.posReceived === ''
              ? total
              : Number(state.posReceived)
            : total;
        const sale = await U.api('/api/sales', {
          method: 'POST',
          body: {
            clientName: state.posClientName || 'Cliente Mostrador',
            items: state.posCart,
            paymentMethod: state.posPaymentMethod,
            amountReceived,
            cardRef: state.posCardRef,
            type: 'pickup',
          },
        });
        state.posCart = [];
        state.posReceived = '';
        state.posCardRef = '';
        state.posClientName = 'Cliente Mostrador';
        await bootstrap();
        openTicketModal(sale);
        U.showToast(
          `Venta ${sale.folio} completada`,
          sale.paymentMethod === 'efectivo' ? `Cambio: ${U.moneyMXN(sale.changeGiven)}` : 'Pago con tarjeta registrado.',
          'success'
        );
      } catch (err) {
        U.showToast('No se pudo cobrar', err.message, 'danger');
      }
    };
  }

  // ==================== INVENTORY ====================
  function renderInventory() {
    const low = state.products.filter((p) => p.stock > 0 && p.stock <= p.minStock).length;
    const out = state.products.filter((p) => p.stock <= 0).length;
    const invValue = state.products.reduce((s, p) => s + p.stock * p.cost, 0);

    document.getElementById('inv-kpis').innerHTML = `
      <div class="card kpi-card"><span class="kpi-label">Productos en catálogo</span><span class="kpi-value">${state.products.length}</span></div>
      <div class="card kpi-card"><span class="kpi-label">Stock bajo</span><span class="kpi-value" style="color:var(--warning);">${low}</span></div>
      <div class="card kpi-card"><span class="kpi-label">Agotados</span><span class="kpi-value" style="color:var(--danger);">${out}</span></div>
      <div class="card kpi-card"><span class="kpi-label">Valor en inventario (costo)</span><span class="kpi-value">${U.money(invValue)}</span></div>
    `;

    document.getElementById('inv-low-only').classList.toggle('active', state.invLowOnly);

    const q = state.invSearch.trim().toLowerCase();
    const list = state.products.filter((p) => {
      if (state.invLowOnly && p.stock > p.minStock) return false;
      if (q && !`${p.name} ${p.category}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const tbody = document.getElementById('inv-table-body');
    tbody.innerHTML = list
      .map((p) => {
        const margin = p.price > 0 ? Math.round(((p.price - p.cost) / p.price) * 100) : 0;
        const badgeClass = p.stock <= 0 ? 'badge-danger' : p.stock <= p.minStock ? 'badge-pending' : 'badge-ok';
        const badgeText = p.stock <= 0 ? 'Agotado' : p.stock <= p.minStock ? 'Stock bajo' : 'Óptimo';
        return `
        <tr>
          <td>
            <div class="prod-cell">
              <img src="${U.escapeHtml(p.image)}" alt="" />
              <div>
                <div style="font-weight:600;">${U.escapeHtml(p.name)}</div>
                <button type="button" class="badge ${p.active ? 'badge-ok' : 'badge-neutral'}" data-toggle-active="${p.id}" style="border:none;cursor:pointer;margin-top:3px;" title="Clic para mostrar u ocultar en la App del Cliente">
                  ${p.active ? 'Visible al cliente' : 'Oculto al cliente'}
                </button>
              </div>
            </div>
          </td>
          <td>${U.escapeHtml(p.category)}</td>
          <td class="tabular">${U.money(p.cost)}</td>
          <td>
            <div class="row-gap" style="flex-wrap:nowrap;">
              <input class="input tabular" style="width:86px;padding:6px 8px;font-size:13px;" type="number" min="0" step="0.5" value="${p.price}" data-price-input="${p.id}" aria-label="Precio de ${U.escapeHtml(p.name)}" />
              <button type="button" class="btn btn-secondary btn-sm" data-save-price="${p.id}" title="Guardar nuevo precio">Guardar</button>
            </div>
          </td>
          <td class="tabular">${margin}%</td>
          <td>
            <div class="qty-control">
              <button class="qty-btn" data-adj="${p.id}|-1">−</button>
              <span class="qty-val tabular">${p.stock}</span>
              <button class="qty-btn" data-adj="${p.id}|1">+</button>
            </div>
          </td>
          <td><span class="badge ${badgeClass}">${badgeText}</span></td>
          <td style="text-align:right;white-space:nowrap;">
            <button class="btn btn-secondary btn-sm" data-edit="${p.id}">Editar</button>
            <button class="btn btn-danger btn-sm" data-del="${p.id}">Eliminar</button>
          </td>
        </tr>`;
      })
      .join('');

    tbody.querySelectorAll('[data-save-price]').forEach((b) => {
      const saveInlinePrice = async () => {
        const id = b.dataset.savePrice;
        const inp = tbody.querySelector(`[data-price-input="${id}"]`);
        const nextPrice = Math.max(0, Number(inp.value || 0));
        const prod = state.products.find((x) => x.id === id);
        if (!prod) return;
        try {
          await U.api(`/api/products/${id}`, { method: 'PATCH', body: { price: nextPrice } });
          U.showToast(
            'Precio actualizado en vivo',
            `${prod.name}: ${U.moneyMXN(nextPrice)} — ya visible para el cliente.`,
            'success'
          );
          await bootstrap();
        } catch (err) {
          U.showToast('Error al cambiar precio', err.message, 'danger');
        }
      };
      b.onclick = saveInlinePrice;
      const inp = tbody.querySelector(`[data-price-input="${b.dataset.savePrice}"]`);
      if (inp) {
        inp.onkeydown = (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            saveInlinePrice();
          }
        };
      }
    });

    tbody.querySelectorAll('[data-toggle-active]').forEach((b) => {
      b.onclick = async () => {
        const prod = state.products.find((x) => x.id === b.dataset.toggleActive);
        if (!prod) return;
        try {
          const nextActive = !prod.active;
          await U.api(`/api/products/${prod.id}`, { method: 'PATCH', body: { active: nextActive } });
          U.showToast(
            nextActive ? 'Visible en menú del cliente' : 'Oculto en menú del cliente',
            `${prod.name} se actualizó en vivo.`,
            nextActive ? 'success' : 'warning'
          );
          await bootstrap();
        } catch (err) {
          U.showToast('Error', err.message, 'danger');
        }
      };
    });

    tbody.querySelectorAll('[data-adj]').forEach((b) => {
      b.onclick = async () => {
        const [id, delta] = b.dataset.adj.split('|');
        await U.api(`/api/products/${id}/adjust-stock`, { method: 'POST', body: { delta: Number(delta) } });
        await bootstrap();
      };
    });
    tbody.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openProductModal(b.dataset.edit)));
    tbody.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => {
        const prod = state.products.find((p) => p.id === b.dataset.del);
        if (!prod) return;
        await U.api(`/api/products/${prod.id}`, { method: 'DELETE' });
        U.showToast('Producto eliminado', `${prod.name} se quitó también del menú del cliente.`, 'warning');
        await bootstrap();
      };
    });
  }

  function openProductModal(id = null) {
    const prod = id ? state.products.find((p) => p.id === id) : null;
    document.getElementById('product-modal-title').textContent = prod ? `Editar: ${prod.name}` : 'Nuevo producto';
    document.getElementById('prod-id').value = prod ? prod.id : '';
    document.getElementById('prod-name').value = prod ? prod.name : '';
    document.getElementById('prod-category').value = prod ? prod.category : 'Cafés';
    document.getElementById('prod-desc').value = prod ? prod.description : '';
    document.getElementById('prod-cost').value = prod ? prod.cost : 20;
    document.getElementById('prod-price').value = prod ? prod.price : 60;
    document.getElementById('prod-stock').value = prod ? prod.stock : 15;
    document.getElementById('prod-min-stock').value = prod ? prod.minStock : 5;
    document.getElementById('prod-unit').value = prod ? prod.unit : 'pieza';
    document.getElementById('prod-image').value = prod ? prod.image : '/assets/latte.jpg';
    document.getElementById('prod-active').checked = prod ? prod.active : true;
    openModal('product-modal');
  }

  document.getElementById('btn-new-product').onclick = () => openProductModal(null);
  document.getElementById('product-form').onsubmit = async (e) => {
    e.preventDefault();
    const id = document.getElementById('prod-id').value;
    const payload = {
      name: document.getElementById('prod-name').value,
      category: document.getElementById('prod-category').value,
      description: document.getElementById('prod-desc').value,
      cost: Number(document.getElementById('prod-cost').value || 0),
      price: Number(document.getElementById('prod-price').value || 0),
      stock: Number(document.getElementById('prod-stock').value || 0),
      minStock: Number(document.getElementById('prod-min-stock').value || 5),
      unit: document.getElementById('prod-unit').value,
      image: document.getElementById('prod-image').value,
      active: document.getElementById('prod-active').checked,
    };
    try {
      if (id) {
        await U.api(`/api/products/${id}`, { method: 'PATCH', body: payload });
        U.showToast('Producto actualizado', payload.name, 'success');
      } else {
        await U.api('/api/products', { method: 'POST', body: payload });
        U.showToast('Producto agregado', payload.name, 'success');
      }
      closeModal('product-modal');
      await bootstrap();
    } catch (err) {
      U.showToast('Error', err.message, 'danger');
    }
  };

  // ==================== PURCHASES ====================
  function renderPurchases() {
    const sel = document.getElementById('pur-product');
    const prevVal = sel.value;
    sel.innerHTML = state.products
      .map((p) => `<option value="${p.id}" data-cost="${p.cost}">${U.escapeHtml(p.name)} (stock: ${p.stock})</option>`)
      .join('');
    if (prevVal && state.products.some((p) => p.id === prevVal)) sel.value = prevVal;

    const syncPurCost = () => {
      const opt = sel.options[sel.selectedIndex];
      if (opt) document.getElementById('pur-cost').value = opt.dataset.cost || 0;
      updatePurTotal();
    };
    const updatePurTotal = () => {
      const qty = Number(document.getElementById('pur-qty').value || 0);
      const cost = Number(document.getElementById('pur-cost').value || 0);
      document.getElementById('pur-total-preview').textContent = U.moneyMXN(qty * cost);
    };
    if (!document.getElementById('pur-cost').value) syncPurCost();
    sel.onchange = syncPurCost;
    document.getElementById('pur-qty').oninput = updatePurTotal;
    document.getElementById('pur-cost').oninput = updatePurTotal;
    updatePurTotal();

    const tbody = document.getElementById('pur-table-body');
    tbody.innerHTML =
      state.purchases.length === 0
        ? `<tr><td colspan="8" style="text-align:center;" class="muted">Sin compras registradas.</td></tr>`
        : state.purchases
            .map(
              (p) => `
          <tr>
            <td><strong>${U.escapeHtml(p.folio)}</strong></td>
            <td class="muted">${U.escapeHtml(U.formatDateTime(p.createdAt))}</td>
            <td>${U.escapeHtml(p.productName)}</td>
            <td>${U.escapeHtml(p.supplier)}</td>
            <td class="tabular">+${p.qty}</td>
            <td class="tabular">${U.money(p.unitCost)}</td>
            <td class="tabular"><strong>${U.money(p.totalCost)}</strong></td>
            <td><span class="badge badge-neutral">${p.paymentMethod === 'tarjeta' ? 'Tarjeta' : 'Efectivo'}</span></td>
          </tr>`
            )
            .join('');
  }

  document.getElementById('purchase-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await U.api('/api/purchases', {
        method: 'POST',
        body: {
          productId: document.getElementById('pur-product').value,
          supplier: document.getElementById('pur-supplier').value,
          qty: Number(document.getElementById('pur-qty').value || 1),
          unitCost: Number(document.getElementById('pur-cost').value || 0),
          paymentMethod: document.getElementById('pur-method').value,
          notes: document.getElementById('pur-notes').value,
        },
      });
      document.getElementById('pur-notes').value = '';
      U.showToast(
        `Compra ${res.purchase.folio} registrada`,
        `Nuevo stock de ${res.product.name}: ${res.product.stock}`,
        'success'
      );
      await bootstrap();
    } catch (err) {
      U.showToast('Error', err.message, 'danger');
    }
  };

  // ==================== SALES & TICKETS ====================
  function renderSales() {
    const s = state.summary;
    document.getElementById('sales-kpis').innerHTML = `
      <div class="card kpi-card"><span class="kpi-label">Total ventas hoy</span><span class="kpi-value">${U.money(s.totalRevenue || 0)}</span><span class="kpi-sub">${s.salesCount || 0} ticket(s)</span></div>
      <div class="card kpi-card"><span class="kpi-label">En efectivo</span><span class="kpi-value">${U.money(s.cashSales || 0)}</span></div>
      <div class="card kpi-card"><span class="kpi-label">Con tarjeta</span><span class="kpi-value">${U.money(s.cardSales || 0)}</span></div>
      <div class="card kpi-card"><span class="kpi-label">Envíos cobrados</span><span class="kpi-value">${U.money(s.deliveryFees || 0)}</span></div>
      <div class="card kpi-card"><span class="kpi-label">Compras / gastos hoy</span><span class="kpi-value">${U.money(s.totalPurchases || 0)}</span></div>
      <div class="card kpi-card"><span class="kpi-label">Ganancia bruta est.</span><span class="kpi-value" style="color:var(--success);">${U.money(s.grossProfit || 0)}</span></div>
    `;

    const q = state.salesSearch.trim().toLowerCase();
    const list = state.sales.filter((sl) => {
      if (state.salesMethod !== 'all' && sl.paymentMethod !== state.salesMethod) return false;
      if (q && !`${sl.folio} ${sl.clientName} ${sl.orderFolio || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const tbody = document.getElementById('sales-table-body');
    tbody.innerHTML =
      list.length === 0
        ? `<tr><td colspan="8" style="text-align:center;" class="muted">Sin tickets para mostrar.</td></tr>`
        : list
            .map(
              (sl) => `
          <tr>
            <td><strong>${U.escapeHtml(sl.folio)}</strong>${sl.orderFolio ? `<div class="muted" style="font-size:11.5px;">${U.escapeHtml(sl.orderFolio)}</div>` : ''}</td>
            <td class="muted">${U.escapeHtml(U.formatDateTime(sl.createdAt))}</td>
            <td>${U.escapeHtml(sl.clientName)}</td>
            <td>${sl.type === 'delivery' ? 'Domicilio' : 'Tienda'}</td>
            <td><span class="badge ${sl.paymentMethod === 'tarjeta' ? 'badge-info' : 'badge-ok'}">${sl.paymentMethod === 'tarjeta' ? 'Tarjeta' : 'Efectivo'}</span></td>
            <td class="tabular">${sl.paymentMethod === 'efectivo' ? `${U.money(sl.amountReceived)} / <strong>${U.money(sl.changeGiven)}</strong>` : sl.cardRef || '—'}</td>
            <td class="tabular"><strong>${U.money(sl.total)}</strong></td>
            <td style="text-align:right;"><button class="btn btn-secondary btn-sm" data-open-tkt="${sl.id}">Ver ticket</button></td>
          </tr>`
            )
            .join('');

    tbody.querySelectorAll('[data-open-tkt]').forEach((b) => {
      b.onclick = () => {
        const sale = state.sales.find((x) => x.id === b.dataset.openTkt);
        if (sale) openTicketModal(sale);
      };
    });
  }

  function openTicketModal(sale) {
    state.activeTicket = sale;
    document.getElementById('admin-ticket-body').innerHTML = U.renderTicketHtml(sale, state.settings);
    openModal('ticket-modal');
  }

  document.getElementById('btn-print-admin-ticket').onclick = () => window.print();
  document.getElementById('btn-copy-ticket').onclick = async () => {
    if (!state.activeTicket) return;
    const text = U.ticketToText(state.activeTicket, state.settings);
    try {
      await navigator.clipboard.writeText(text);
      U.showToast('Ticket copiado', 'Listo para pegar en WhatsApp o notas.', 'success');
    } catch {
      U.showToast('No se pudo copiar', 'Selecciona el texto del ticket manualmente.', 'warning');
    }
  };

  // ==================== CLIENTS ====================
  function renderClients() {
    const kpiWrap = document.getElementById('clients-kpis');
    const tbody = document.getElementById('clients-table-body');
    if (!kpiWrap || !tbody) return;

    const total = state.clients.length;
    const googleUsers = state.clients.filter((c) => c.hasGoogle).length;
    const localUsers = state.clients.filter((c) => c.hasPassword).length;
    const totalOrders = state.clients.reduce((sum, c) => sum + Number(c.ordersCount || 0), 0);

    kpiWrap.innerHTML = `
      <div class="card kpi-card"><span class="kpi-label">Cuentas registradas</span><span class="kpi-value">${total}</span><span class="kpi-sub">Clientes con cuenta propia</span></div>
      <div class="card kpi-card"><span class="kpi-label">Con correo y contraseña</span><span class="kpi-value">${localUsers}</span></div>
      <div class="card kpi-card"><span class="kpi-label">Vinculadas con Google</span><span class="kpi-value">${googleUsers}</span></div>
      <div class="card kpi-card"><span class="kpi-label">Pedidos de cuentas</span><span class="kpi-value">${totalOrders}</span></div>
    `;

    const q = state.clientsSearch.trim().toLowerCase();
    const list = state.clients.filter((c) => {
      if (!q) return true;
      return `${c.fullName || ''} ${c.username || ''} ${c.email || ''} ${c.phone || ''}`.toLowerCase().includes(q);
    });

    tbody.innerHTML =
      list.length === 0
        ? `<tr><td colspan="8" style="text-align:center;" class="muted">Aún no hay clientes registrados con esta búsqueda.</td></tr>`
        : list
            .map((c) => {
              const badges = [];
              if (c.hasGoogle) badges.push('<span class="badge badge-info">Google</span>');
              if (c.hasPassword) badges.push('<span class="badge badge-ok">Correo</span>');
              return `
          <tr>
            <td><strong>${U.escapeHtml(c.fullName || c.username)}</strong></td>
            <td class="muted">@${U.escapeHtml(c.username)}</td>
            <td>${U.escapeHtml(c.email)}</td>
            <td><div class="row-gap" style="gap:4px;">${badges.join('')}</div></td>
            <td class="muted">${U.escapeHtml(c.phone || '—')}</td>
            <td class="tabular">${c.ordersCount || 0}</td>
            <td class="tabular"><strong>${U.money(c.totalSpent || 0)}</strong></td>
            <td class="muted">${U.escapeHtml(U.formatDateTime(c.createdAt))}</td>
          </tr>`;
            })
            .join('');
  }

  // ==================== SETTINGS & SECURITY ====================
  function renderAdminSecurity() {
    const a = state.admin || {};
    document.getElementById('adm-sec-username').value = a.username || 'admin';
    document.getElementById('adm-sec-email').value = a.email || '';

    const statusBadge = document.getElementById('admin-pwd-status-badge');
    if (a.usingDefaultPassword) {
      statusBadge.className = 'badge badge-pending';
      statusBadge.textContent = 'Contraseña inicial (cámbiala)';
    } else {
      statusBadge.className = 'badge badge-ok';
      statusBadge.textContent = 'Contraseña personalizada';
    }

    const upd = document.getElementById('adm-pwd-updated');
    if (upd) {
      upd.textContent = a.updatedAt ? `Última actualización: ${U.formatDateTime(a.updatedAt)}` : '';
    }
  }

  function renderStorageStatus() {
    const card = document.getElementById('storage-status-card');
    const badge = document.getElementById('storage-status-badge');
    const desc = document.getElementById('storage-status-desc');
    const meta = document.getElementById('storage-status-meta');
    if (!card || !badge || !desc) return;
    const st = state.storage;
    if (!st) return;

    if (st.persistent) {
      badge.className = 'badge badge-ok';
      badge.textContent = st.label || 'Permanente';
      card.style.borderLeft = '4px solid var(--success)';
    } else {
      badge.className = 'badge badge-pending';
      badge.textContent = st.label || 'Temporal';
      card.style.borderLeft = '4px solid var(--warning)';
    }
    desc.textContent = st.description || '';
    if (meta) {
      const parts = [];
      if (st.lastSavedAt) parts.push(`Último guardado: ${U.formatDateTime(st.lastSavedAt)}`);
      if (st.lastSaveError) parts.push(`Último error: ${st.lastSaveError}`);
      meta.textContent = parts.join(' · ');
    }
  }

  function renderSettings() {
    renderStorageStatus();
    renderAdminSecurity();
    document.getElementById('set-name').value = state.settings.businessName || '';
    document.getElementById('set-phone').value = state.settings.phone || '';
    document.getElementById('set-address').value = state.settings.address || '';
    document.getElementById('set-tagline').value = state.settings.tagline || '';
    document.getElementById('set-footer').value = state.settings.ticketFooter || '';
    document.getElementById('set-delivery-fee').value = state.settings.defaultDeliveryFee ?? 30;

    const gInput = document.getElementById('set-google-client-id');
    const gBadge = document.getElementById('google-status-badge');
    const gHint = document.getElementById('google-env-hint');
    if (gInput) {
      gInput.value = state.settings.googleClientId || '';
      gInput.disabled = Boolean(state.settings.googleClientIdFromEnv);
    }
    if (gBadge) {
      if (state.settings.googleAuthEnabled) {
        gBadge.className = 'badge badge-ok';
        gBadge.textContent = state.settings.googleClientIdFromEnv ? 'Activo (Render ENV)' : 'Activo';
      } else {
        gBadge.className = 'badge badge-neutral';
        gBadge.textContent = 'Pendiente';
      }
    }
    if (gHint) {
      gHint.textContent = state.settings.googleClientIdFromEnv
        ? 'Configurado mediante la variable de entorno GOOGLE_CLIENT_ID en el servidor.'
        : 'En Google Cloud Console agrega la URL de tu app en Render como "Authorized JavaScript origin".';
    }
  }

  document.getElementById('adm-new-pwd').oninput = () => {
    const val = document.getElementById('adm-new-pwd').value;
    const info = U.evaluatePasswordStrength(val);
    const meter = document.getElementById('adm-pwd-strength');
    meter.querySelectorAll('.strength-bar').forEach((bar, i) => {
      bar.style.background = i < info.score ? info.color : 'var(--border)';
    });
    const label = meter.querySelector('.strength-label');
    label.textContent = info.label;
    label.style.color = info.color;
  };

  document.querySelectorAll('[data-toggle-admin-pwd]').forEach((btn) => {
    btn.onclick = () => {
      const inp = document.getElementById(btn.dataset.toggleAdminPwd);
      if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
    };
  });

  document.getElementById('admin-security-form').onsubmit = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('adm-sec-error');
    errEl.classList.add('hidden');
    const currentPassword = document.getElementById('adm-cur-pwd').value;
    const newPassword = document.getElementById('adm-new-pwd').value;
    const confirm = document.getElementById('adm-new-pwd-confirm').value;

    if (newPassword !== confirm) {
      errEl.textContent = 'La nueva contraseña y su confirmación no coinciden.';
      errEl.classList.remove('hidden');
      return;
    }

    try {
      const res = await U.api('/api/admin/change-password', {
        method: 'POST',
        body: {
          currentPassword,
          newPassword,
          username: document.getElementById('adm-sec-username').value.trim(),
          email: document.getElementById('adm-sec-email').value.trim(),
        },
      });
      if (res.token) U.setAdminToken(res.token);
      state.admin = res.admin || state.admin;
      document.getElementById('adm-cur-pwd').value = '';
      document.getElementById('adm-new-pwd').value = '';
      document.getElementById('adm-new-pwd-confirm').value = '';
      document.getElementById('adm-new-pwd').dispatchEvent(new Event('input'));
      renderHeaderAndBadges();
      renderAdminSecurity();
      connectEvents();
      U.showToast(
        'Contraseña de administrador actualizada',
        'Se cerraron las demás sesiones abiertas por seguridad.',
        'success'
      );
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  };

  document.getElementById('settings-form').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        businessName: document.getElementById('set-name').value.trim(),
        phone: document.getElementById('set-phone').value.trim(),
        address: document.getElementById('set-address').value.trim(),
        tagline: document.getElementById('set-tagline').value.trim(),
        ticketFooter: document.getElementById('set-footer').value.trim(),
        defaultDeliveryFee: Number(document.getElementById('set-delivery-fee').value || 0),
      };
      const gInput = document.getElementById('set-google-client-id');
      if (gInput && !gInput.disabled) {
        payload.googleClientId = gInput.value.trim();
      }
      state.settings = await U.api('/api/settings', {
        method: 'PATCH',
        body: payload,
      });
      renderSettings();
      U.showToast('Configuración guardada', 'Los cambios ya están activos en ambas apps.', 'success');
    } catch (err) {
      U.showToast('Error', err.message, 'danger');
    }
  };

  document.getElementById('btn-toggle-store').onclick = async () => {
    try {
      state.settings = await U.api('/api/settings', {
        method: 'PATCH',
        body: { storeOpen: !state.settings.storeOpen },
      });
      renderHeaderAndBadges();
      U.showToast(
        state.settings.storeOpen ? 'Tienda abierta' : 'Tienda cerrada',
        state.settings.storeOpen ? 'Los clientes pueden enviar pedidos.' : 'Pedidos pausados temporalmente.',
        state.settings.storeOpen ? 'success' : 'warning'
      );
    } catch (err) {
      U.showToast('Error', err.message, 'danger');
    }
  };

  document.getElementById('btn-reset-demo').onclick = async () => {
    const ok = window.confirm(
      '¿Seguro que deseas restablecer el menú, pedidos y ventas a los datos demo? Tus cambios en el menú se perderán (tu contraseña y las cuentas de clientes se conservan).'
    );
    if (!ok) return;
    await U.api('/api/reset', { method: 'POST' });
    U.showToast('Datos demo restablecidos', 'Se conservaron las cuentas de clientes y tu contraseña de administrador.', 'success');
    await bootstrap();
  };

  document.getElementById('btn-admin-notifs').onclick = () => {
    const list = document.getElementById('a-notif-list');
    list.innerHTML =
      state.notifications.length === 0
        ? `<div class="empty-state"><strong>Sin alertas</strong></div>`
        : state.notifications
            .map(
              (n) => `
          <div class="card" style="padding:12px 14px;border-left:4px solid ${
            n.type === 'low_stock' ? 'var(--warning)' : 'var(--primary)'
          };">
            <div class="row-between">
              <strong style="font-size:14px;">${U.escapeHtml(n.title)}</strong>
              <span class="muted" style="font-size:11.5px;">${U.escapeHtml(U.formatTimeAgo(n.createdAt))}</span>
            </div>
            <p class="muted" style="margin-top:4px;">${U.escapeHtml(n.message)}</p>
          </div>`
            )
            .join('');
    openModal('a-notif-modal');
  };

  document.getElementById('btn-a-notif-read').onclick = async () => {
    await U.api('/api/notifications/read-all', { method: 'POST', body: { audience: 'admin' } });
    state.notifications.forEach((n) => (n.read = true));
    renderHeaderAndBadges();
    closeModal('a-notif-modal');
  };

  document.getElementById('btn-logout').onclick = async () => {
    try {
      await U.api('/api/admin/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    U.clearAdminToken();
    location.reload();
  };

  // Search/Filter bindings
  document.getElementById('pos-search').oninput = (e) => {
    state.posSearch = e.target.value;
    renderPos();
  };
  document.getElementById('inv-search').oninput = (e) => {
    state.invSearch = e.target.value;
    renderInventory();
  };
  document.getElementById('inv-low-only').onclick = () => {
    state.invLowOnly = !state.invLowOnly;
    renderInventory();
  };
  document.getElementById('sales-search').oninput = (e) => {
    state.salesSearch = e.target.value;
    renderSales();
  };
  const clientsSearchEl = document.getElementById('clients-search');
  if (clientsSearchEl) {
    clientsSearchEl.oninput = (e) => {
      state.clientsSearch = e.target.value;
      renderClients();
    };
  }
  document.querySelectorAll('#sales-filter-method button').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('#sales-filter-method button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.salesMethod = btn.dataset.m;
      renderSales();
    };
  });

  // Real-time SSE (admin-scoped)
  function connectEvents() {
    if (adminEventSource) {
      try { adminEventSource.close(); } catch {}
      adminEventSource = null;
    }
    const es = new EventSource('/api/events?role=admin');
    adminEventSource = es;

    es.addEventListener('order_created', (e) => {
      const order = JSON.parse(e.data);
      upsertOrder(order);
      renderOrders();
      renderHeaderAndBadges();
      U.playChime('order');
      U.notifyBrowser(`Nuevo pedido ${order.folio}`, `${order.clientName} — ${U.moneyMXN(order.subtotal)}`);
    });
    es.addEventListener('order_updated', (e) => {
      upsertOrder(JSON.parse(e.data));
      renderOrders();
      renderHeaderAndBadges();
    });
    es.addEventListener('admin_products_changed', async () => {
      try {
        state.products = await U.api('/api/products');
        renderPos();
        renderInventory();
        renderPurchases();
        renderHeaderAndBadges();
      } catch (err) {
        if (err.status === 401) forcePinScreen();
      }
    });
    es.addEventListener('summary_updated', (e) => {
      state.summary = JSON.parse(e.data);
      renderOrders();
      renderSales();
      renderHeaderAndBadges();
      if (state.section === 'clients') loadClients();
    });
    es.addEventListener('sale_created', (e) => {
      const sale = JSON.parse(e.data);
      if (!state.sales.some((s) => s.id === sale.id)) state.sales.unshift(sale);
      renderSales();
    });
    es.addEventListener('purchase_created', (e) => {
      const pur = JSON.parse(e.data);
      if (!state.purchases.some((p) => p.id === pur.id)) state.purchases.unshift(pur);
      renderPurchases();
    });
    es.addEventListener('notification', (e) => {
      const notif = JSON.parse(e.data);
      if (notif.audience !== 'admin') return;
      state.notifications.unshift(notif);
      renderHeaderAndBadges();
      U.showToast(notif.title, notif.message, notif.type === 'low_stock' ? 'warning' : 'default');
    });
    es.addEventListener('reset', () => bootstrap());
  }

  initAuth();
})();
