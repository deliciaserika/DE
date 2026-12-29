'use strict';

window.ErikaUtils = (function () {
  function money(n) {
    const val = Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
    return `$${val.toFixed(2)}`;
  }

  function moneyMXN(n) {
    return `${money(n)} MXN`;
  }

  function formatDateTime(iso) {
    if (!iso) return '';
    try {
      return new Intl.DateTimeFormat('es-MX', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  }

  function formatTimeAgo(iso) {
    const diff = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (diff < 60) return 'Hace un momento';
    if (diff < 3600) return `Hace ${Math.floor(diff / 60)} min`;
    if (diff < 86400) return `Hace ${Math.floor(diff / 3600)} h`;
    return formatDateTime(iso);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const STATUS_META = {
    pending: { label: 'Pendiente de aprobación', badge: 'badge-pending', step: 1 },
    accepted: { label: 'Aceptado', badge: 'badge-accepted', step: 2 },
    preparing: { label: 'En preparación', badge: 'badge-preparing', step: 2 },
    ready: { label: 'Listo para recoger', badge: 'badge-ready', step: 3 },
    on_the_way: { label: 'En camino', badge: 'badge-on_the_way', step: 3 },
    delivered: { label: 'Entregado', badge: 'badge-delivered', step: 4 },
    rejected: { label: 'Rechazado', badge: 'badge-rejected', step: 0 },
  };

  function statusMeta(status) {
    return STATUS_META[status] || { label: status, badge: 'badge-neutral', step: 0 };
  }

  function showToast(title, message = '', variant = 'default') {
    let wrap = document.getElementById('toast-container');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.id = 'toast-container';
      wrap.className = 'toast-container';
      document.body.appendChild(wrap);
    }
    const el = document.createElement('div');
    el.className = `toast ${variant}`;
    el.innerHTML = `<div class="toast-title">${escapeHtml(title)}</div>${
      message ? `<div class="toast-msg">${escapeHtml(message)}</div>` : ''
    }`;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 4800);
  }

  function playChime(kind = 'order') {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = kind === 'order' ? [523.25, 659.25, 783.99] : [659.25, 880];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.11, ctx.currentTime + i * 0.12 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.12);
        osc.stop(ctx.currentTime + i * 0.12 + 0.38);
      });
    } catch {
      // ignore autoplay restriction
    }
  }

  function notifyBrowser(title, body) {
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body, icon: '/assets/icon.jpg' });
      }
    } catch {
      // ignore
    }
  }

  function getAdminToken() {
    try {
      return sessionStorage.getItem('erika_admin_token') || localStorage.getItem('erika_admin_token') || '';
    } catch {
      return '';
    }
  }

  function setAdminToken(token) {
    try {
      if (token) {
        sessionStorage.setItem('erika_admin_token', token);
        localStorage.removeItem('erika_admin_token');
      } else {
        sessionStorage.removeItem('erika_admin_token');
        localStorage.removeItem('erika_admin_token');
      }
    } catch {
      // ignore
    }
  }

  function clearAdminToken() {
    setAdminToken('');
  }

  function getClientToken() {
    try {
      return localStorage.getItem('erika_client_token') || '';
    } catch {
      return '';
    }
  }

  function setClientToken(token) {
    try {
      if (token) localStorage.setItem('erika_client_token', token);
      else localStorage.removeItem('erika_client_token');
    } catch {
      // ignore
    }
  }

  function clearClientToken() {
    setClientToken('');
  }

  function evaluatePasswordStrength(pwd) {
    const val = String(pwd || '');
    if (!val) return { score: 0, label: '', color: 'var(--border)' };
    let score = 0;
    if (val.length >= 6) score += 1;
    if (val.length >= 8) score += 1;
    if (val.length >= 12) score += 1;
    if (/[a-z]/.test(val) && /[A-Z]/.test(val)) score += 1;
    if (/\d/.test(val)) score += 1;
    if (/[^a-zA-Z0-9]/.test(val)) score += 1;

    if (score <= 2) return { score: 1, label: 'Débil', color: 'var(--danger)' };
    if (score <= 3) return { score: 2, label: 'Media', color: 'var(--warning)' };
    if (score <= 4) return { score: 3, label: 'Buena', color: '#3B7A57' };
    return { score: 4, label: 'Muy segura', color: 'var(--success)' };
  }

  async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (window.location.pathname.startsWith('/admin')) {
      const token = getAdminToken();
      if (token) headers['X-Admin-Token'] = token;
    } else if (window.location.pathname.startsWith('/cliente')) {
      const token = getClientToken();
      if (token) headers['X-Client-Token'] = token;
    }
    const res = await fetch(path, {
      ...options,
      credentials: 'same-origin',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Ocurrió un error al procesar la solicitud.');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function renderTicketHtml(sale, settings = {}) {
    const biz = settings.businessName || 'Delicias Erika';
    const addr = settings.address || '';
    const phone = settings.phone || '';
    const footer = settings.ticketFooter || '¡Gracias por tu preferencia!';
    const itemsHtml = (sale.items || [])
      .map(
        (it) => `
      <div class="ticket-row">
        <span>${it.qty}x ${escapeHtml(it.name)}</span>
        <span class="tabular">${money(it.price * it.qty)}</span>
      </div>`
      )
      .join('');

    return `
      <div class="ticket-paper" id="print-ticket-zone">
        <div class="ticket-center">
          <div class="ticket-brand">${escapeHtml(biz.toUpperCase())}</div>
          ${addr ? `<div>${escapeHtml(addr)}</div>` : ''}
          ${phone ? `<div>Tel: ${escapeHtml(phone)}</div>` : ''}
        </div>
        <hr class="ticket-hr" />
        <div class="ticket-row"><span>FOLIO:</span><span><strong>${escapeHtml(sale.folio)}</strong></span></div>
        ${sale.orderFolio ? `<div class="ticket-row"><span>PEDIDO:</span><span>${escapeHtml(sale.orderFolio)}</span></div>` : ''}
        <div class="ticket-row"><span>FECHA:</span><span>${escapeHtml(formatDateTime(sale.createdAt))}</span></div>
        <div class="ticket-row"><span>CLIENTE:</span><span>${escapeHtml(sale.clientName || 'Mostrador')}</span></div>
        <div class="ticket-row"><span>MODO:</span><span>${sale.type === 'delivery' ? 'A domicilio' : 'En tienda'}</span></div>
        <hr class="ticket-hr" />
        ${itemsHtml}
        <hr class="ticket-hr" />
        <div class="ticket-row"><span>SUBTOTAL:</span><span class="tabular">${money(sale.subtotal)}</span></div>
        ${
          sale.deliveryFee > 0
            ? `<div class="ticket-row"><span>ENVÍO:</span><span class="tabular">${money(sale.deliveryFee)}</span></div>`
            : ''
        }
        <div class="ticket-row ticket-total" style="margin-top:4px;">
          <span>TOTAL:</span>
          <span class="tabular">${moneyMXN(sale.total)}</span>
        </div>
        <hr class="ticket-hr" />
        <div class="ticket-row">
          <span>PAGO:</span>
          <span>${sale.paymentMethod === 'tarjeta' ? 'TARJETA' : 'EFECTIVO'}</span>
        </div>
        ${
          sale.paymentMethod === 'efectivo'
            ? `<div class="ticket-row"><span>RECIBIDO:</span><span class="tabular">${money(sale.amountReceived)}</span></div>
               <div class="ticket-row"><span><strong>CAMBIO:</strong></span><span class="tabular"><strong>${money(sale.changeGiven)}</strong></span></div>`
            : sale.cardRef
            ? `<div class="ticket-row"><span>REF:</span><span>${escapeHtml(sale.cardRef)}</span></div>`
            : ''
        }
        <hr class="ticket-hr" />
        <div class="ticket-center" style="margin-top:8px;">
          <div>${escapeHtml(footer)}</div>
          <div style="margin-top:4px;font-size:11px;">*** COMPROBANTE DE VENTA ***</div>
        </div>
      </div>
    `;
  }

  function ticketToText(sale, settings = {}) {
    const biz = settings.businessName || 'Delicias Erika';
    const lines = [
      `*${biz}*`,
      settings.address || '',
      `Folio: ${sale.folio}`,
      `Fecha: ${formatDateTime(sale.createdAt)}`,
      `Cliente: ${sale.clientName || 'Mostrador'}`,
      '--------------------',
      ...(sale.items || []).map((it) => `${it.qty}x ${it.name} — ${money(it.price * it.qty)}`),
      '--------------------',
      `Subtotal: ${money(sale.subtotal)}`,
      ...(sale.deliveryFee > 0 ? [`Envío: ${money(sale.deliveryFee)}`] : []),
      `*TOTAL: ${moneyMXN(sale.total)}*`,
      `Pago: ${sale.paymentMethod === 'tarjeta' ? 'Tarjeta' : 'Efectivo'}`,
      ...(sale.paymentMethod === 'efectivo'
        ? [`Recibido: ${money(sale.amountReceived)}`, `Cambio: ${money(sale.changeGiven)}`]
        : []),
      '',
      settings.ticketFooter || '¡Gracias por tu preferencia!',
    ];
    return lines.filter((l, idx) => l !== '' || idx === lines.length - 2).join('\n');
  }

  function registerSW() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }

  return {
    money,
    moneyMXN,
    formatDateTime,
    formatTimeAgo,
    escapeHtml,
    statusMeta,
    showToast,
    playChime,
    notifyBrowser,
    api,
    getAdminToken,
    setAdminToken,
    clearAdminToken,
    getClientToken,
    setClientToken,
    clearClientToken,
    evaluatePasswordStrength,
    renderTicketHtml,
    ticketToText,
    registerSW,
  };
})();
