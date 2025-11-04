// /api/js/app.address.bridge.js
(function () {
  // Ejemplos de eventos que podrías ya tener:
  // - arribo:address:selected  -> { address }
  // - arribo:address:quote     -> { address, shippingCents }
  // Normalizamos a: arribo:address:validated

  let lastAddress = null;
  let lastShipping = 0;

  document.addEventListener('arribo:address:selected', (e) => {
    lastAddress = e?.detail?.address || null;
  });

  document.addEventListener('arribo:address:quote', (e) => {
    if (!e || !e.detail) return;
    lastAddress  = e.detail.address || lastAddress;
    lastShipping = e.detail.shippingCents|0;

    if (lastAddress) {
      document.dispatchEvent(new CustomEvent('arribo:address:validated', {
        detail: {
          address: lastAddress,
          shippingCents: lastShipping
        }
      }));
    }
  });
})();
