// Our Devices: MeshCentral carga este archivo en todas sus páginas como scripts/ourdevices-connect.js?v=<huella>
// (domains."".customFiles, lo pone render-config.mjs): la URL cambia con cada versión y la caché no sirve una vieja.
// Con ?odconnect=1, que añade la web de Our Devices al abrir el escritorio en su iframe, pulsa
// "Conectar" en cuanto el equipo está listo, para no quedarse en la pantalla negra de "Desconectado".
// Solo hace lo que el usuario podría hacer con ese botón: los permisos y el consentimiento del grupo siguen aplicando.
(function () {
  'use strict';
  if (window.__ourDevicesConnect) return; // por si se carga dos veces
  window.__ourDevicesConnect = true;
  var params;
  try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
  var framed = false;
  try { framed = window.top !== window.self; } catch (e) { framed = true; }
  if (params.get('odconnect') !== '1') {
    // Dentro de Our Devices siempre debería venir: si falta, se dice (warn: la consola suele ocultar info).
    if (framed) { try { console.warn('[Our Devices] Conexión automática: la URL no trae odconnect=1'); } catch (e) { } }
    return;
  }

  var TICK_MS = 500;
  var MAX_TICKS = 120;   // 60 s esperando a que el equipo y su agente estén listos
  var MAX_CALLS = 6;     // intentos de conexión si MeshCentral aún no la acepta
  var ticks = 0, calls = 0, lastReason = '';

  function log(reason) {
    if (reason !== lastReason) { lastReason = reason; try { console.warn('[Our Devices] Conexión automática: ' + reason); } catch (e) { } }
  }

  log('activa');
  var timer = setInterval(function () {
    ticks += 1;
    if (ticks > MAX_TICKS) { clearInterval(timer); log('se agotó la espera (' + lastReason + ')'); return; }
    try {
      // Variables y funciones globales de la página del equipo de MeshCentral (default.handlebars).
      if (typeof desktop !== 'undefined' && desktop != null) { clearInterval(timer); log('conectando'); return; }
      if (typeof xxcurrentView === 'undefined' || typeof connectDesktop !== 'function') { log('la página no ha cargado'); return; }
      if (xxcurrentView !== 11 || !currentNode) { log('esperando el equipo'); return; }
      if (typeof xxdialogMode !== 'undefined' && xxdialogMode) { log('hay un diálogo abierto'); return; }
      var button = document.getElementById('connectbutton1');
      if (!button || button.disabled || button.offsetParent === null) { log('el botón Conectar no está disponible (¿agente desconectado?)'); return; }
      if (calls >= MAX_CALLS) { clearInterval(timer); log('MeshCentral no inició la conexión'); return; }
      calls += 1;
      log('pulsando Conectar (intento ' + calls + ')');
      connectDesktop(null, 1);
    } catch (e) { log('error: ' + e.message); }
  }, TICK_MS);
})();
