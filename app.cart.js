// /api/js/app.cart.js
(function () {
  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const fmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
  const toNum = (v) => {
    const n = typeof v === 'string' ? Number(v.replace(/[^\d.-]/g, '')) : Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const escapeHtml = (s) =>
    (s || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

  function ensureDrawer() {
    if ($('#arriboCartDrawer')) return;
    const wrap = document.createElement('div');
    wrap.id = 'arriboCartDrawer';
    wrap.innerHTML = `
      <style>
        #arriboCartDrawer{position:fixed;inset:0;pointer-events:none;z-index:99999}
        #arriboCartScrim{position:absolute;inset:0;background:rgba(0,0,0,.35);opacity:0;transition:opacity .2s}
        #arriboCartPanel{position:absolute;top:0;right:0;width:min(440px,92vw);height:100%;background:#fff;
          box-shadow:-8px 0 24px rgba(0,0,0,.18);transform:translateX(100%);transition:transform .25s;
          display:flex;flex-direction:column;font-family:system-ui,Segoe UI,Roboto,Arial}
        #arriboCartHeader{padding:16px;border-bottom:1px solid #eee;display:flex;justify-content:space-between;align-items:center}
        #arriboCartBody{flex:1;overflow:auto;padding:8px 12px}
        #arriboCartFooter{border-top:1px solid #eee;padding:12px;display:flex;flex-direction:column;gap:8px}
        .row{display:flex;justify-content:space-between;align-items:center}
        .total{font-size:18px;font-weight:800}
        .btn{cursor:pointer}
        .btn-ghost{background:transparent;border:1px solid #ddd;border-radius:12px;padding:10px 12px}
        .btn-primary{background:#111;color:#fff;border:none;border-radius:12px;padding:12px 14px;font-weight:700}
        .cart-item{display:grid;grid-template-columns:1fr auto;gap:10px;align-items:center;padding:12px 0;border-bottom:1px dashed #eee}
        .title{font-weight:700}
        .meta{font-size:12px;color:#666;margin-top:2px}
        .qty{display:flex;align-items:center;gap:8px;margin-top:8px}
        .qty .qbtn{border:1px solid #ddd;background:#fafafa;border-radius:10px;min-width:32px;height:32px;font-weight:700}
        .qty .del{border:1px solid #f2c; background:#fff; color:#c00; border-radius:10px; padding:6px 10px}
      </style>
      <div id="arriboCartScrim" aria-hidden="true"></div>
      <aside id="arriboCartPanel" role="dialog" aria-label="Carrito">
        <header id="arriboCartHeader">
          <strong>Tu carrito</strong>
          <button id="cartClose" class="btn btn-ghost" aria-label="Cerrar">✕</button>
        </header>
        <div id="arriboCartBody">
          <ul id="cartItemsList" style="list-style:none;margin:0;padding:0"></ul>
        </div>
        <footer id="arriboCartFooter">
          <div class="row"><span>Subtotal</span><span id="cartSubtotal" class="total">$0.00</span></div>
          <button id="cartCheckout" class="btn btn-primary">Ir a pagar</button>
        </footer>
      </aside>
    `;
    document.body.appendChild(wrap);
    $('#arriboCartScrim').addEventListener('click', closeDrawer);
    $('#cartClose').addEventListener('click', closeDrawer);
    $('#cartCheckout').addEventListener('click', (e) => {
      e.preventDefault();
      // Abrir el checkout (Paso 1: Dirección). Stripe se montará en Paso 2.
      if (window.ArriboCheckout && typeof window.ArriboCheckout.open === 'function') {
        window.ArriboCheckout.open();
      } else {
        // Fallback por si el módulo aún no está cargado
        document.dispatchEvent(new Event('arribo:checkout:open'));
      }
      closeDrawer(); // opcional: cerrar el carrito al abrir el checkout
    });

  }

  function openDrawer() {
    ensureDrawer();
    const scrim = $('#arriboCartScrim');
    const panel = $('#arriboCartPanel');
    $('#arriboCartDrawer').style.pointerEvents = 'auto';
    requestAnimationFrame(() => {
      scrim.style.opacity = '1';
      panel.style.transform = 'translateX(0)';
    });
  }

  function closeDrawer() {
    const scrim = $('#arriboCartScrim');
    const panel = $('#arriboCartPanel');
    if (!scrim || !panel) return;
    scrim.style.opacity = '0';
    panel.style.transform = 'translateX(100%)';
    setTimeout(() => { $('#arriboCartDrawer').style.pointerEvents = 'none'; }, 250);
  }

  // Helpers para localizar línea en window.cart
  function keyOf(it) {
    // usa item_code si existe; si no, name+price
    const code = (it && it.item_code) ? String(it.item_code) : '';
    return code || `${it?.name ?? ''}|${toNum(it?.price)}`;
  }
  function indexByKey(arr, key) {
    return arr.findIndex(x => keyOf(x) === key);
  }

  function writeBackAndRefresh() {
    renderFromWindowCart();
  }

  function renderFromWindowCart() {
    ensureDrawer();
    const listEl = $('#cartItemsList');
    const subtotalEl = $('#cartSubtotal');
    if (!listEl || !subtotalEl) return;

    const arr = Array.isArray(window.cart) ? window.cart : [];
    listEl.innerHTML = '';

    let subtotalCents = 0;

    if (arr.length === 0) {
      listEl.innerHTML = `<li style="padding:16px;color:#666">Tu carrito está vacío.</li>`;
    } else {
      arr.forEach((it) => {
        const qty = Math.max(0, toNum(it.quantity));
        const price = toNum(it.price);
        const lineCents = Math.round(price * 100) * qty;
        subtotalCents += lineCents;
        const k = keyOf(it);

        const li = document.createElement('li');
        li.className = 'cart-item';
        li.setAttribute('data-price', price.toFixed(2));
        li.setAttribute('data-qty', String(qty));
        li.innerHTML = `
          <div>
            <div class="title">${escapeHtml(it.name || 'Producto')}${it.brand ? ' — ' + escapeHtml(it.brand) : ''}</div>
            <div class="meta">${escapeHtml(it.description || '')}</div>
            <div class="qty" aria-label="Cantidad">
              <button class="qbtn minus" aria-label="Quitar 1">−</button>
              <span class="qval">${qty}</span>
              <button class="qbtn plus" aria-label="Agregar 1">+</button>
              <button class="del" aria-label="Eliminar">Eliminar</button>
            </div>
          </div>
          <div><strong>${fmt.format(lineCents/100)}</strong></div>
        `;

        // Controles
        const btnMinus = li.querySelector('.minus');
        const btnPlus  = li.querySelector('.plus');
        const btnDel   = li.querySelector('.del');
        const qSpan    = li.querySelector('.qval');

        btnMinus.addEventListener('click', () => {
          const i = indexByKey(window.cart, k);
          if (i < 0) return;
          const q = Math.max(0, toNum(window.cart[i].quantity) - 1);
          window.cart[i].quantity = q;
          if (q === 0) window.cart.splice(i, 1);
          writeBackAndRefresh();
        });

        btnPlus.addEventListener('click', () => {
          const i = indexByKey(window.cart, k);
          if (i < 0) return;
          const q = toNum(window.cart[i].quantity) + 1;
          window.cart[i].quantity = q;
          writeBackAndRefresh();
        });

        btnDel.addEventListener('click', () => {
          const i = indexByKey(window.cart, k);
          if (i < 0) return;
          window.cart.splice(i, 1);
          writeBackAndRefresh();
        });

        listEl.appendChild(li);
      });
    }

    subtotalEl.textContent = fmt.format(subtotalCents / 100);

    // Notifica al sistema de pagos
    document.dispatchEvent(new CustomEvent('arribo:cart:total', {
      detail: { subtotalCents }
    }));

    // Refresca tu badge (id="cartCount")
    const badge = $('#cartCount');
    if (badge) {
      const totalQty = arr.reduce((s, x) => s + Math.max(0, toNum(x.quantity)), 0);
      badge.textContent = String(totalQty);
      badge.setAttribute('data-count', String(totalQty));
      badge.setAttribute('data-total', (subtotalCents/100).toFixed(2));
      badge.title = `${totalQty} artículos — ${fmt.format(subtotalCents/100)}`;
    }
  }

  function attachBadgeHandlers() {
    const badge = $('#cartCount');
    const anchor = $('#scroll-to-top');
    const handler = (e) => {
      e.preventDefault();
      e.stopPropagation();
      renderFromWindowCart();
      openDrawer();
    };
    if (badge) badge.addEventListener('click', handler);
    if (anchor) anchor.addEventListener('click', handler);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      attachBadgeHandlers();
      renderFromWindowCart();
    });
  } else {
    attachBadgeHandlers();
    renderFromWindowCart();
  }

  window.addEventListener('pageshow', () => renderFromWindowCart());
})();
