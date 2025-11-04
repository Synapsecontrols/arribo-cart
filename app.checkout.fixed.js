// /api/js/app.checkout.js
(function () {
  const $ = (s, c=document) => c.querySelector(s);
  const fmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

  // --- Estado ---
  let subtotalCents = 0;
  let shippingCents = 0;
  let addressPayload = null;

  // Mantén sincronizado el subtotal desde el carrito
  let __co_cartTick;
document.addEventListener('arribo:cart:total', (e) => {
  clearTimeout(__co_cartTick);
  __co_cartTick = setTimeout(() => {
    if (!e || !e.detail) return;
    subtotalCents = e.detail.subtotalCents|0;
    refreshTotals();
  }, 20);
});

  // Normalización de eventos provenientes de app.pay.inline.address.js (via bridge)
  document.addEventListener('arribo:address:validated', (e) => {
    // e.detail: { address, shippingCents }
    if (!e || !e.detail) return;
    addressPayload = e.detail.address || null;
    shippingCents = e.detail.shippingCents|0;
    refreshTotals();
    enableContinue();
  });

  // --- UI ---
  function ensureDrawer() {
    if ($('#arriboCheckoutDrawer')) return;

    const el = document.createElement('div');
    el.id = 'arriboCheckoutDrawer';
    el.innerHTML = `
      <style>
        #arriboCheckoutDrawer{position:fixed;inset:0;z-index:10000;pointer-events:none}
        .co-scrim{position:absolute;inset:0;background:rgba(0,0,0,.35);opacity:0;transition:opacity .2s}
        .co-panel{position:absolute;top:0;right:0;width:min(520px,96vw);height:100%;background:#fff;
          transform:translateX(100%);transition:transform .25s;box-shadow:-8px 0 24px rgba(0,0,0,.18);
          display:flex;flex-direction:column;font-family:system-ui,Segoe UI,Roboto,Arial}
        .co-header{padding:16px 16px;border-bottom:1px solid #eee;display:flex;align-items:center;gap:8px}
        .co-steps{display:flex;gap:8px;align-items:center}
        .chip{padding:6px 10px;border-radius:999px;border:1px solid #ddd;font-weight:700}
        .chip.on{background:#111;color:#fff;border-color:#111}
        .co-body{flex:1;overflow:auto}
        .co-section{padding:14px 16px 2px}
        .co-row{display:flex;gap:10px}
        .co-col{flex:1}
        .co-input{width:100%;border:1px solid #ddd;border-radius:10px;padding:10px 12px}
        .co-label{font-size:12px;color:#666;margin-bottom:6px}
        .co-map{height:260px;border-radius:12px;border:1px solid #eee;overflow:hidden;background:#f6f6f6}
        .co-footer{border-top:1px solid #eee;padding:12px;display:flex;flex-direction:column;gap:10px}
        .row{display:flex;justify-content:space-between;align-items:center}
        .total{font-weight:800}
        .btn{cursor:pointer}
        .btn-ghost{background:#fff;border:1px solid #ddd;border-radius:12px;padding:10px 12px}
        .btn-primary{background:#111;color:#fff;border:none;border-radius:12px;padding:12px 14px;font-weight:700}
        .btn[disabled]{opacity:.5;pointer-events:none}
        /* Payment mount area */
        #coPaymentMount{min-height:140px;border:1px dashed #e5e5e5;border-radius:12px;padding:14px}
      </style>
      <div class="co-scrim" id="coScrim"></div>
      <aside class="co-panel" id="coPanel" role="dialog" aria-label="Checkout">
        <header class="co-header">
          <button id="coClose" class="btn-ghost" aria-label="Cerrar">✕</button>
          <div class="co-steps">
            <span id="step1Chip" class="chip on">1. Dirección</span>
            <span>→</span>
            <span id="step2Chip" class="chip">2. Pago</span>
          </div>
        </header>

        <div class="co-body">
          <!-- Paso 1: Dirección -->
          
          <section id="coStep1" class="co-section">
            <div class="co-row">
              <div class="co-col">
                <div class="co-label">Nombre completo</div>
                <input id="coName" class="co-input" placeholder="Juan Pérez" autocomplete="name">
              </div>
              <div class="co-col">
                <div class="co-label">Teléfono</div>
                <input id="coPhone" class="co-input" placeholder="+52 ..." autocomplete="tel">
              </div>
            </div>

            <div style="height:10px"></div>

            <div id="coMap" class="co-map"></div>
            <small style="color:#666">Busca o mueve el marcador para definir tu dirección.</small>
          </section>


          <!-- Paso 2: Pago -->
          <section id="coStep2" class="co-section" hidden>
            <div id="coPaymentMount">
              <div id="card-element"></div>
            </div>
          </section>
        </div>

        <footer class="co-footer">
          <div class="row">
            <span>Productos</span><span id="coSubtotal" class="total">$0.00</span>
          </div>
          <div class="row">
            <span>Envío</span><span id="coShipping">$0.00</span>
          </div>
          <div class="row">
            <span>Total</span><span id="coTotal" class="total">$0.00</span>
          </div>
          <div class="row" style="gap:8px">
            <button id="coBack" class="btn-ghost">Regresar</button>
            <button id="coNext" class="btn-primary">Continuar</button>
            <button id="coPay"  class="btn-primary" hidden>Pagar ahora</button>
          </div>
        </footer>
      </aside>
    `;
    document.body.appendChild(el);

    // Listeners UI
    $('#coClose').addEventListener('click', close);
    $('#coScrim').addEventListener('click', close);
    $('#coBack').addEventListener('click', back);
    $('#coNext').addEventListener('click', next);
    $('#coPay').addEventListener('click', pay);

    // Montar mapa de dirección (tu script existente)
    document.dispatchEvent(new CustomEvent('arribo:address:ensureMap', {
      detail: {
        container: '#coMap',
        inputs: {
          name:        '#coName',
          phone:       '#coPhone',
          addressLine: '#coAddressLine',
          neighborhood:'#coNeighborhood',
          city:        '#coCity',
          state:       '#coState',
          zip:         '#coZip'
        },
        // Pasamos el token si lo tienes en ArriboConfig
        token: (window.ArriboConfig && (window.ArriboConfig.mapboxToken || window.ArriboConfig.MAPBOX_TOKEN)) || undefined
      }
    }));

    // Paso inicial
    setStep(1);
    refreshTotals();
  }

  function open() {
    ensureDrawer();
    const wrap = $('#arriboCheckoutDrawer');
    const scrim = $('#coScrim');
    const panel = $('#coPanel');
    wrap.style.pointerEvents = 'auto';
    requestAnimationFrame(() => {
      scrim.style.opacity = '1';
      panel.style.transform = 'translateX(0)';
    });
  }

  function close() {
    const wrap = $('#arriboCheckoutDrawer');
    const scrim = $('#coScrim');
    const panel = $('#coPanel');
    if (!wrap) return;
    scrim.style.opacity = '0';
    panel.style.transform = 'translateX(100%)';
    setTimeout(() => { wrap.style.pointerEvents = 'none'; }, 250);
  }

  // Navegación entre pasos
  function setStep(n) {
    const s1 = $('#coStep1'), s2 = $('#coStep2');
    const c1 = $('#step1Chip'), c2 = $('#step2Chip');
    const btnNext = $('#coNext'), btnPay = $('#coPay');

    if (n === 1) {
      s1.hidden = false; s2.hidden = true;
      c1.classList.add('on'); c2.classList.remove('on');
      btnNext.hidden = false; btnPay.hidden = true;
      disableContinueUntilValid();
    } else {
      s1.hidden = true; s2.hidden = false;
      c1.classList.remove('on'); c2.classList.add('on');
      btnNext.hidden = true; btnPay.hidden = false;

      // Montar/actualizar pago: avisamos a tu app.payment.js
      document.dispatchEvent(new Event('arribo:payment:ensureMounted'));
      // Reenviamos el total actualizado (fallback por si tu payment lo usa directo)
      emitTotalsForPayment();
    }
  }

  function back() {
    const s2 = !$('#coStep2').hidden;
    if (s2) setStep(1); else close();
  }

  function next() {
    // Requiere addressPayload y shippingCents definidos por la validación
    if (!addressPayload) return; 
    setStep(2);
  }

  function pay() {
    // Dispara submit en tu flujo de pago (Stripe / Node-RED)
    document.dispatchEvent(new CustomEvent('arribo:payment:submit', {
      detail: {
        address: addressPayload,
        amounts: {
          subtotalCents,
          shippingCents,
          totalCents: subtotalCents + shippingCents
        }
      }
    }));
  }

  // Totales
  function refreshTotals() {
    $('#coSubtotal') && ($('#coSubtotal').textContent = fmt.format((subtotalCents||0)/100));
    $('#coShipping') && ($('#coShipping').textContent = fmt.format((shippingCents||0)/100));
    $('#coTotal')    && ($('#coTotal').textContent    = fmt.format(((subtotalCents||0)+(shippingCents||0))/100));

    // Mantén sincronía con payment.js si necesita el total cada cambio
    emitTotalsForPayment();
  }

  function emitTotalsForPayment() {
    const sig = `${subtotalCents|0}|${shippingCents|0}`;
    if (window.__co_lastSig === sig) return;
    window.__co_lastSig = sig;
    document.dispatchEvent(new CustomEvent('arribo:checkout:total', {
      detail: {
        subtotalCents,
        shippingCents,
        totalCents: (subtotalCents|0)+(shippingCents|0)
      }
    }));
  }
    }));
  }

  function disableContinueUntilValid() {
    const btnNext = $('#coNext');
    if (btnNext) btnNext.setAttribute('disabled', 'disabled');
  }
  function enableContinue() {
    const btnNext = $('#coNext');
    if (btnNext) btnNext.removeAttribute('disabled');
  }

  // Exponer open() para integrarlo con tu botón “Ir a pagar” del carrito
  window.ArriboCheckout = { open };

  // Hook desde el carrito: cuando presionan “Ir a pagar”, muchos de tus scripts ya lanzan esto:
  document.addEventListener('arribo:payment:ensureMounted', () => {
    // Si entra por el botón del carrito, abrimos el checkout directamente
    // (No forzamos paso 2; dejamos paso 1 para capturar dirección)
  });

  // Abre también si no hay botón dedicado (por ejemplo desde un CTA)
  // window.ArriboCheckout.open();
})();
