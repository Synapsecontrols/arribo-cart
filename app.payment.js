// js/app/app.payment.js
(function () {
  const cfg = window.ArriboConfig || {};
  const apiBase = (cfg.apiBase || "").replace(/\/$/, "");
  const endpoints = cfg.endpoints || {};
  const currency = (cfg.currency || "mxn").toLowerCase();

  // Estado local
  const state = {
    subtotalCents: 0,
    shippingCents: 0,
    totalCents: 0,
    clientSecret: null,
    orderId: null
  };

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

  function refreshTotalUI() {
    state.totalCents = Math.max(0, (state.subtotalCents || 0) + (state.shippingCents || 0));
    if (totalEl) totalEl.textContent = centsToDisplay(state.totalCents);
    document.dispatchEvent(new CustomEvent('arribo:cart:total', {
      detail: { totalFormatted: totalEl?.textContent || centsToDisplay(state.totalCents) }
    }));
  }

  function computeSubtotalFromDom() {
    let sum = 0;
    document.querySelectorAll('#cartItemsList li[data-price][data-qty]').forEach(li => {
      const price = Math.round(parseFloat(li.getAttribute('data-price') || '0') * 100);
      const qty = parseInt(li.getAttribute('data-qty') || '0', 10);
      if (!isNaN(price) && !isNaN(qty)) sum += (price * qty);
    });
    return sum;
  }

  // ==== Integración con carrito y envío ====
  document.addEventListener('arribo:cart:total', (e) => {
    const d = e.detail || {};
    if (typeof d.subtotalCents === 'number') state.subtotalCents = d.subtotalCents;
    if (typeof d.shippingCents === 'number') state.shippingCents = d.shippingCents;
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
    if (typeof d.cents === 'number') state.shippingCents = d.cents;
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

  // ==== Crear PaymentIntent (via backend) ====
  async function createPIOrOrder() {
    const bodyBase = {
      currency,
      amount_cents: state.totalCents || 0,
      name: nameEl?.value || '',
      phone: phoneEl?.value || ''
    };

    if (endpoints.ordersCreate) {
      const res = await fetch(apiBase + endpoints.ordersCreate, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(bodyBase)
      });
      if (!res.ok) throw new Error('ordersCreate falló: ' + res.status);
      const data = await res.json();
      state.orderId = data.order_id || null;
      state.clientSecret = data.client_secret || null;
      if (typeof data.amount_cents === 'number') state.totalCents = data.amount_cents;
      return state.clientSecret;
    }

    if (endpoints.piCreate) {
      const res = await fetch(apiBase + endpoints.piCreate, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(bodyBase)
      });
      if (!res.ok) throw new Error('piCreate falló: ' + res.status);
      const data = await res.json();
      state.clientSecret = data.client_secret || null;
      if (typeof data.amount_cents === 'number') state.totalCents = data.amount_cents;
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

  // ==== Botón interno oculto ====
  submitBtn?.addEventListener('click', async () => {
    try {
      ensureStripeMounted();
      await confirmPayment();
    } catch (err) {
      console.error(err);
    }
  });

  // ==== NUEVO: Escuchar el evento global del checkout ====
  document.addEventListener('arribo:payment:submit', async (e) => {
    try {
      ensureStripeMounted();
      const d = e.detail || {};
      if (typeof d.amounts?.totalCents === 'number') state.totalCents = d.amounts.totalCents;
      if (typeof d.amounts?.shippingCents === 'number') state.shippingCents = d.amounts.shippingCents;
      if (typeof d.amounts?.subtotalCents === 'number') state.subtotalCents = d.amounts.subtotalCents;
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
    setShippingCents: (c) => { state.shippingCents = Math.max(0, parseInt(c || 0, 10)); refreshTotalUI(); }
  };
})();
