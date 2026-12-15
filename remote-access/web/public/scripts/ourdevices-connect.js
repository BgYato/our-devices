// Our Devices: MeshCentral carga este archivo en todas sus páginas como scripts/ourdevices-connect.js?v=<huella>
// (domains."".customFiles, lo pone render-config.mjs): la URL cambia con cada versión y la caché no sirve una vieja.
//
// Solo actúa con ?odconnect=1, que añade la web de Our Devices al abrir el escritorio en su iframe:
//   - pulsa "Conectar" en cuanto el equipo está listo (lo mismo que haría el usuario: los permisos y el
//     consentimiento del grupo siguen aplicando);
//   - con odkiosk=1 deja solo el escritorio (sin pestañas, barras ni paneles de MeshCentral);
//   - con odparent=<origen> avisa a Our Devices del estado de la conexión y atiende sus órdenes
//     (Ctrl+Alt+Supr, reconectar), solo desde la ventana padre y con ese origen.
(function () {
  'use strict';
  if (window.__ourDevicesConnect) return; // por si se carga dos veces
  window.__ourDevicesConnect = true;

  function warn(text) { try { console.warn('[Our Devices] Conexión automática: ' + text); } catch (e) { } }

  var params;
  try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
  var framed = false;
  try { framed = window.top !== window.self; } catch (e) { framed = true; }
  if (params.get('odconnect') !== '1') {
    // Dentro de Our Devices siempre debería venir: si falta, se dice (warn: la consola suele ocultar info).
    if (framed) { warn('la URL no trae odconnect=1'); }
    return;
  }

  var parentOrigin = null;
  var requested = params.get('odparent');
  if (framed && requested && /^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(requested)) { parentOrigin = requested; }
  var kiosk = framed && params.get('odkiosk') === '1';

  var lastReason = '';
  function log(reason) { if (reason !== lastReason) { lastReason = reason; warn(reason); } }

  /** Mensaje a Our Devices: solo a su origen (si no es el de la ventana padre, el navegador lo descarta). */
  function post(type, data) {
    if (!parentOrigin) return;
    var message = { source: 'ourdevices-remote', type: type };
    for (var key in data) { message[key] = data[key]; }
    try { window.parent.postMessage(message, parentOrigin); } catch (e) { }
  }

  // ---- Modo quiosco: solo el escritorio ----
  if (kiosk) {
    var style = document.createElement('style');
    style.textContent = [
      'html.od-kiosk #masthead, html.od-kiosk #mastheadx, html.od-kiosk #topbar, html.od-kiosk #footer,',
      'html.od-kiosk #page_leftbar, html.od-kiosk #p11title, html.od-kiosk #p11warning, html.od-kiosk #p11warning2,',
      'html.od-kiosk #deskarea1, html.od-kiosk #deskarea4, html.od-kiosk #DeskTools, html.od-kiosk #idx_deskFullBtn2 { display: none !important; }',
      'html.od-kiosk, html.od-kiosk body { background: #000 !important; overflow: hidden !important; }',
      'html.od-kiosk #deskarea3x { height: 100vh !important; max-height: 100vh !important; }',
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
    document.documentElement.classList.add('od-kiosk');
  }
  /** Si no se logra conectar, se vuelve a la interfaz normal para que el usuario pueda hacerlo a mano. */
  function leaveKiosk() { document.documentElement.classList.remove('od-kiosk'); }

  // ---- Conexión ----
  var TICK_MS = 500;
  var MAX_TICKS = 120;   // 60 s esperando a que el equipo y su agente estén listos
  var MAX_CALLS = 6;     // intentos de conexión si MeshCentral aún no la acepta
  var connectTimer = null, ticks = 0, calls = 0, fullApplied = false;

  function hasDesktop() { return typeof desktop !== 'undefined' && desktop != null; }

  function connectTick() {
    ticks += 1;
    if (ticks > MAX_TICKS) { giveUp('se agotó la espera (' + lastReason + ')'); return; }
    try {
      // Variables y funciones globales de la página del equipo de MeshCentral (default.handlebars).
      if (hasDesktop()) { stopConnecting(); log('conectando'); return; }
      if (typeof xxcurrentView === 'undefined' || typeof connectDesktop !== 'function') { log('la página no ha cargado'); return; }
      if (xxcurrentView !== 11 || !currentNode) { log('esperando el equipo'); return; }
      if (kiosk && !fullApplied && typeof deskToggleFull === 'function') {
        fullApplied = true; // pantalla completa dentro de la página: el escritorio ocupa todo el iframe
        if (!document.body.classList.contains('fulldesk')) { deskToggleFull(); }
      }
      if (typeof xxdialogMode !== 'undefined' && xxdialogMode) { log('hay un diálogo abierto'); return; }
      var button = document.getElementById('connectbutton1');
      // En modo quiosco la barra está oculta: se mira si el botón está activo, no si se ve.
      if (!button || button.disabled || (!kiosk && button.offsetParent === null)) { log('el botón Conectar no está disponible (¿agente desconectado?)'); return; }
      if (calls >= MAX_CALLS) { giveUp('MeshCentral no inició la conexión'); return; }
      calls += 1;
      log('pulsando Conectar (intento ' + calls + ')');
      connectDesktop(null, 1);
    } catch (e) { log('error: ' + e.message); }
  }

  function startConnecting() {
    if (connectTimer || hasDesktop()) return;
    ticks = 0; calls = 0;
    connectTimer = setInterval(connectTick, TICK_MS);
  }
  function stopConnecting() { if (connectTimer) { clearInterval(connectTimer); connectTimer = null; } }
  function giveUp(reason) {
    stopConnecting();
    log(reason);
    leaveKiosk();
    post('state', { state: 'failed', reason: lastReason });
    reported = 'failed';
  }

  // ---- Órdenes de Our Devices ----
  window.addEventListener('message', function (event) {
    if (!parentOrigin || event.source !== window.parent || event.origin !== parentOrigin) return;
    var data = event.data;
    if (!data || data.source !== 'ourdevices') return;
    try {
      if (data.action === 'cad' && typeof sendCAD === 'function') { sendCAD(); }
      if (data.action === 'connect') {
        if (kiosk) { document.documentElement.classList.add('od-kiosk'); }
        startConnecting();
      }
    } catch (e) { warn('error: ' + e.message); }
  });

  // ---- Estado para Our Devices (State de MeshCentral: 0 desconectado, 1-2 conectando, 3 conectado) ----
  var reported = '';
  setInterval(function () {
    var current = hasDesktop() ? desktop.State : 0;
    var state = current === 3 ? 'connected' : (current > 0 || connectTimer) ? 'connecting' : (reported === 'failed' ? 'failed' : 'disconnected');
    if (state !== reported) {
      reported = state;
      post('state', { state: state });
      if (state === 'connected' && typeof deskAdjust === 'function') { try { deskAdjust(); } catch (e) { } }
    }
  }, TICK_MS);

  startConnecting();
})();
