// js/app/app.pay.inline.address.js
(function () {
  const cfg = window.ArriboConfig || {};
  const MAPBOX_TOKEN = cfg.mapboxToken || cfg.MAPBOX_TOKEN || '';
  const DEFAULT_CENTER = [-106.4869, 31.7619]; // Cd. Juárez
  const BASE_SHIPPING_CENTS = 5000; // $50 MXN base

  function ensureMapbox() {
    if (!window.mapboxgl || !MAPBOX_TOKEN) {
      console.error('Mapbox no disponible o falta mapboxToken en config.js');
      return false;
    }
    mapboxgl.accessToken = MAPBOX_TOKEN;
    return true;
  }

  // Función para calcular distancia (km) entre dos coordenadas
  function haversine(lat1, lon1, lat2, lon2) {
    const R = 6371; // km
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  // Cálculo de envío dinámico
  function calculateShipping(lat, lon) {
    // Punto base (centro)
    const baseLat = DEFAULT_CENTER[1];
    const baseLon = DEFAULT_CENTER[0];
    const dist = haversine(lat, lon, baseLat, baseLon);
    let cost = BASE_SHIPPING_CENTS;
    if (dist > 5) cost += 2000; // +$20 por más de 5 km
    if (dist > 10) cost += 4000; // +$40 por más de 10 km
    return Math.round(cost);
  }

  // --- Evento principal del checkout ---
  document.addEventListener('arribo:address:ensureMap', (e) => {
    if (!ensureMapbox()) return;

    const detail = e?.detail || {};
    const containerSelector = detail.container || '#coMap';
    const container = document.querySelector(containerSelector);
    if (!container) return console.error('No se encontró contenedor de mapa');

    // Crear mapa limpio
    const map = new mapboxgl.Map({
      container,
      style: 'mapbox://styles/mapbox/streets-v12',
      center: DEFAULT_CENTER,
      zoom: 12
    });
    map.addControl(new mapboxgl.NavigationControl(), 'top-right');

    // Crear geocoder (en la esquina superior del mapa)
    const geocoder = new MapboxGeocoder({
      accessToken: MAPBOX_TOKEN,
      mapboxgl: mapboxgl,
      marker: false,
      placeholder: 'Buscar dirección...',
      countries: 'mx'
    });

    // Insertar geocoder dentro del mapa
    const geocoderContainer = document.createElement('div');
    geocoderContainer.className = 'mapboxgl-ctrl-top-left';
    map.getContainer().appendChild(geocoderContainer);
    geocoderContainer.appendChild(geocoder.onAdd(map));

    // Crear marcador
    let marker = new mapboxgl.Marker({ draggable: true })
      .setLngLat(DEFAULT_CENTER)
      .addTo(map);

    // Función común para validar dirección y emitir shipping
    function updateAddress(place, coords) {
      const [lon, lat] = coords;
      const shippingCents = calculateShipping(lat, lon);
      document.dispatchEvent(new CustomEvent('arribo:address:validated', {
        detail: {
          address: { text: place, lon, lat },
          shippingCents
        }
      }));
      console.log('✅ Dirección validada:', place, shippingCents / 100, 'MXN');
    }

    // Evento al seleccionar desde el buscador
    geocoder.on('result', (ev) => {
      const place = ev.result.place_name;
      const coords = ev.result.geometry.coordinates;
      marker.setLngLat(coords);
      map.flyTo({ center: coords, zoom: 14 });
      updateAddress(place, coords);
    });

    // Evento al mover el marcador manualmente
    marker.on('dragend', () => {
      const coords = Object.values(marker.getLngLat());
      updateAddress('Ubicación manual', coords);
    });

    // Resize después de abrir el drawer
    setTimeout(() => map.resize(), 400);
  });
})();
