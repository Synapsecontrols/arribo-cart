// js/app/app.payment.js
(function () {
  const cfg = window.ArriboConfig || {};
  const apiBaseRaw = (cfg.apiBase || "").trim(); // puede venir con /api o sin /api
  const endpoints = cfg.endpoints || {};
  const currency = (cfg.currency || "mxn").toLowerCase();

  // --- Join robusto base+path (evita /api/API o //) ---
  function joinURL(base, path) {
    if (!path) return base || "";
    if (/^https?:\/\//i.test(path)) return path; // endpoint absoluto
    const b = (base || "").replace(/\/+$/, "");  // sin trailing /
    let p = (path[0] === "/" ? path : "/" + path); // con leading /

    // Evitar /api duplicado (si base ya termina en /api y path empieza con /api/…)
    if (/(^|\/)api$/i.test(b) && /^\/api(\/|$)/i.test(p)) {
      p = p.replace(/^\/api/i, ""); // quita 1 vez /api
      if (p[0] !== "/") p = "/" + p;
    }
    return b + p;
  }

  // --- Adapter de endpoints (acepta tus nombres actuales) ---
  const EP = {
    piCreate: endpoints.piCreate
      || endpoints.createPaymentIntent
      || endpoints.CREATE_PI
      || "/api/pi-create",

    piCheck: endpoints.piCheck
      || endpoints.checkPaymentIntent
      || endpoints.CHECK_PAYMENT_INTENT
      || "/api/pi-check",

    ordersCreate: endpoints.ordersCreate
      || endpoints.orderStore
      || endpoints.ORDER_STORE
      || "/api/order-store",
  };

  // Estado local
  const state = {
    subtotalCents: 0,
    shippingCents: 0,
    totalCents: 0,
    clientSecret: null,
    orderId: null
  };
  state._rtu_busy = false; state._lastSig = '';


  const qs = s => document.querySelector(s);
  const totalEl = qs('#totalPrice');
  const cardErrorsEl = qs('#card-errors');
  const submitBtn = qs('#submitPayment');

  const nameEl = qs('#customerName');
  const phoneEl = qs('#customerPhone');

  let stripe = null;
  let elements = null;
  let card = null;
  let mounted = false;

  // ==== Helpers ====
  function centsToDisplay(cents) {
    const v = (cents || 0) / 100;
    const locale = (currency === 'mxn') ? 'es-MX' : 'en-US';
    const curr = (currency === 'mxn') ? 'MXN' : 'USD';
    return v.toLocaleString(locale, { style: 'currency', currency: curr, maximumFractionDigits: 2 });
  }

  function clampIntCents(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return 0;
    return Math.max(0, Math.floor(v));
  }

  function refreshTotalUI() {
        if (state._rtu_busy) return;
    state._rtu_busy = true;
    try {
      state.totalCents = clampIntCents((state.subtotalCents || 0) + (state.shippingCents || 0));
      if (totalEl) totalEl.textContent = centsToDisplay(state.totalCents);
      const sig = `${state.subtotalCents}|${state.shippingCents}|${state.totalCents}`;
      if (state._lastSig !== sig) {
        state._lastSig = sig;
        document.dispatchEvent(new CustomEvent('arribo:cart:total', {
          detail: {
            subtotalCents: state.subtotalCents|0,
            shippingCents: state.shippingCents|0,
            totalCents: state.totalCents|0,
            totalFormatted: totalEl?.textContent || centsToDisplay(state.totalCents)
          }
        }));
      }
    } finally {
      state._rtu_busy = false;
    }

    }));
  }

  function computeSubtotalFromDom() {
    let sum = 0;
    document.querySelectorAll('#cartItemsList li[data-price][data-qty]').forEach(li => {
      const price = Math.round(parseFloat(li.getAttribute('data-price') || '0') * 100);
      const qty = parseInt(li.getAttribute('data-qty') || '0', 10);
      if (!isNaN(price) && !isNaN(qty)) sum += (price * qty);
    });
    return clampIntCents(sum);
  }

  // ==== Integración con carrito y envío ====
    // Escucha SOLO totales provenientes del checkout (evitamos loop):
  document.addEventListener('arribo:checkout:total', (e) => {
    const d = (e && e.detail) || {};
    if (typeof d.subtotalCents === 'number') state.subtotalCents = clampIntCents(d.subtotalCents);
    if (typeof d.shippingCents === 'number') state.shippingCents = clampIntCents(d.shippingCents);
    refreshTotalUI();
  });

document.addEventListener('arribo:checkout:step', (e) => {
    const step = e.detail?.step;
    if (step === 1) {
      const sub = computeSubtotalFromDom();
      if (sub > 0) {
        state.subtotalCents = sub;
        refreshTotalUI();
      }
    }
  });

  document.addEventListener('arribo:shipping:updated', (e) => {
    const d = e.detail || {};
    if (typeof d.cents === 'number') state.shippingCents = clampIntCents(d.cents);
    refreshTotalUI();
  });

  // ==== Stripe Elements mount ====
  function ensureStripeMounted() {
    if (mounted) return;
    if (!cfg.stripePublishableKey) { console.error('Falta stripePublishableKey en config'); return; }
    stripe = window.Stripe(cfg.stripePublishableKey);
    elements = stripe.elements();
    card = elements.create('card', { hidePostalCode: true });
    card.mount('#card-element');
    mounted = true;

    card.on('change', function (event) {
      if (cardErrorsEl) cardErrorsEl.textContent = event.error ? event.error.message : '';
    });
  }
  document.addEventListener('arribo:payment:ensureMounted', ensureStripeMounted);

  // ==== Crear PaymentIntent / Orden (via backend) ====
  async function createPIOrOrder() {
    // Asegura que total sea entero > 0
    state.totalCents = clampIntCents(state.totalCents);
    if (state.totalCents <= 0) throw new Error('El total debe ser mayor a 0.');

    const bodyBase = {
      currency,
      amount_cents: state.totalCents,
      name: nameEl?.value || '',
      phone: phoneEl?.value || ''
    };

    // Utilidad para mejores errores
    async function parseOrText(res) {
      const txt = await res.text();
      try { return JSON.parse(txt); } catch { return { raw: txt }; }
    }

    // 1) Orden + PI (recomendado)
    if (EP.ordersCreate) {
      const url = joinURL(apiBaseRaw, EP.ordersCreate);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',                     // << IMPORTANTE para cookie
        body: JSON.stringify(bodyBase)
      });
      if (!res.ok) {
        const err = await parseOrText(res);
        throw new Error(`ordersCreate falló: ${res.status} ${err?.message || ''}`);
      }
      const data = await res.json();
      state.orderId = data.order_id || null;
      state.clientSecret = data.client_secret || null;
      if (typeof data.amount_cents === 'number') state.totalCents = clampIntCents(data.amount_cents);
      return state.clientSecret;
    }

    // 2) Fallback: PaymentIntent directo
    if (EP.piCreate) {
      const url = joinURL(apiBaseRaw, EP.piCreate);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(bodyBase)
      });
      if (!res.ok) {
        const err = await parseOrText(res);
        throw new Error(`piCreate falló: ${res.status} ${err?.message || ''}`);
      }
      const data = await res.json();
      state.clientSecret = data.client_secret || null;
      if (typeof data.amount_cents === 'number') state.totalCents = clampIntCents(data.amount_cents);
      return state.clientSecret;
    }

    throw new Error('No hay endpoint configurado para crear el PaymentIntent/Orden.');
  }

  async function confirmPayment() {
    if (!stripe || !card) throw new Error('Stripe no montado.');
    if (!state.clientSecret) await createPIOrOrder();

    const result = await stripe.confirmCardPayment(state.clientSecret, {
      payment_method: {
        card,
        billing_details: {
          name: nameEl?.value || undefined,
          phone: phoneEl?.value || undefined
        }
      }
    });

    if (result.error) {
      if (cardErrorsEl) cardErrorsEl.textContent = result.error.message || 'Error de pago';
      throw new Error(result.error.message || 'Error de pago');
    } else if (result.paymentIntent && result.paymentIntent.status === 'succeeded') {
      cardErrorsEl && (cardErrorsEl.textContent = '');
      document.dispatchEvent(new CustomEvent('arribo:payment:succeeded', {
        detail: { order_id: state.orderId, payment_intent: result.paymentIntent.id }
      }));
      return true;
    }
    return false;
  }

  // ==== Botón interno oculto (si existiera) ====
  submitBtn?.addEventListener('click', async () => {
    try {
      ensureStripeMounted();
      await confirmPayment();
    } catch (err) {
      console.error(err);
    }
  });

  // ==== Listener global desde el checkout ====
  document.addEventListener('arribo:payment:submit', async (e) => {
    try {
      ensureStripeMounted();
      const d = e.detail || {};
      if (typeof d.amounts?.totalCents === 'number') state.totalCents = clampIntCents(d.amounts.totalCents);
      if (typeof d.amounts?.shippingCents === 'number') state.shippingCents = clampIntCents(d.amounts.shippingCents);
      if (typeof d.amounts?.subtotalCents === 'number') state.subtotalCents = clampIntCents(d.amounts.subtotalCents);
      refreshTotalUI();

      console.log('🟢 Evento arribo:payment:submit recibido:', d);
      await confirmPayment();
    } catch (err) {
      console.error('❌ Error en arribo:payment:submit', err);
      if (cardErrorsEl) cardErrorsEl.textContent = err.message || 'Error en el pago.';
    }
  });

  // ==== Inicialización total ====
  setTimeout(() => {
    if (!state.subtotalCents) {
      state.subtotalCents = computeSubtotalFromDom();
      refreshTotalUI();
    }
  }, 400);

  // ==== API pública ====
  window.ArriboPayment = {
    ensureMounted: ensureStripeMounted,
    getTotals: () => ({ ...state }),
    setShippingCents: (c) => { state.shippingCents = Math.max(0, clampIntCents(c)); refreshTotalUI(); }
  };
})();
