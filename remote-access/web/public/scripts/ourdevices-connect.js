// Our Devices: MeshCentral carga este archivo en todas sus páginas como scripts/ourdevices-connect.js?v=<huella>
// (domains."".customFiles, lo pone render-config.mjs): la URL cambia con cada versión y la caché no sirve una vieja.
//
// Solo actúa con ?odconnect=1, que añade la web de Our Devices al abrir el escritorio en su iframe:
//   - pulsa "Conectar" en cuanto el equipo está listo (lo mismo que haría el usuario: los permisos y el
//     consentimiento del grupo siguen aplicando);
//   - con odkiosk=1 deja solo el escritorio (sin pestañas, barras ni paneles de MeshCentral);
//   - con odparent=<origen> avisa a Our Devices del estado de la conexión (y de latencia, duración y si
//     el control está activo) y atiende sus órdenes: atajos de teclado, escribir texto, portapapeles,
//     solo ver / controlar y reconectar. Solo desde la ventana padre y con ese origen.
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
  // Atajos permitidos (formato de MeshCentral: 0x01 Shift, 0x02 Alt, 0x08 Ctrl, 0x10 Win en el byte alto; tecla abajo).
  var SHORTCUTS = [0x0A002E, 0x09001B, 0x100000, 0x10004C, 0x100044, 0x100045, 0x100052, 0x100049, 0x020009, 0x020073, 0x08001B, 0x00002C, 0x00001B, 0x00000D, 0x000009];
  var ENTER = 0x00000D;
  var MAX_TYPE = 2000, MAX_CLIP = 65535;
  var CLIP_TAG = 7701; // etiqueta de nuestras peticiones de portapapeles: el agente la devuelve tal cual
  var hooked = false, clipSetPending = false;

  function connected() { return hasDesktop() && desktop.State === 3; }

  /** Las respuestas del portapapeles llegan por la conexión de MeshCentral: se interceptan las nuestras. */
  function hookServer() {
    if (hooked || typeof meshserver === 'undefined' || !meshserver || typeof meshserver.onMessage !== 'function') return hooked;
    var original = meshserver.onMessage;
    meshserver.onMessage = function (server, message) {
      try {
        if (message && message.type === 'getclip' && message.tag === CLIP_TAG) {
          post('clipboard', { text: typeof message.data === 'string' ? message.data : '' });
          return;
        }
        if (message && message.type === 'setclip' && clipSetPending) {
          clipSetPending = false;
          post('clipboard-set', { success: message.success !== false });
        }
      } catch (e) { }
      return original.apply(this, arguments);
    };
    hooked = true;
    return true;
  }

  function sendShortcut(code) {
    if (SHORTCUTS.indexOf(code) === -1 || !connected()) return;
    if (code === 0x0A002E) { sendCAD(); return; }
    // deskSendKeys() envía lo elegido en su selector: se elige (y se añade si falta) y se pulsa.
    var select = document.getElementById('deskkeys');
    if (!select || typeof deskSendKeys !== 'function') return;
    var value = String(code), found = false;
    for (var i = 0; i < select.options.length; i++) { if (select.options[i].value === value) { found = true; } }
    if (!found) { var option = document.createElement('option'); option.value = value; option.textContent = value; select.appendChild(option); }
    select.value = value;
    deskSendKeys();
  }

  /** Teclea el texto; cada salto de línea es un Enter, y con enter=true se pulsa Enter al terminar. */
  function typeText(text, enter) {
    if (typeof text !== 'string' || text.length > MAX_TYPE || !connected() || typeof showDeskTypeEx !== 'function') return;
    if (!text && !enter) return;
    var lines = text.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      if (lines[i]) { showDeskTypeEx(lines[i]); }
      if (i < lines.length - 1 || enter === true) { sendShortcut(ENTER); }
    }
  }

  function setRemoteClipboard(text) {
    if (typeof text !== 'string' || text.length > MAX_CLIP || !connected()) return;
    if (desktop.m && desktop.m.setClipboard) { desktop.m.setClipboard(text); post('clipboard-set', { success: true }); return; }
    hookServer();
    clipSetPending = true;
    meshserver.send({ action: 'msg', type: 'setclip', nodeid: currentNode._id, data: text });
  }

  function getRemoteClipboard() {
    if (!connected()) return;
    if (desktop.m && desktop.m.getClipboard) { post('clipboard', { text: desktop.m.getClipboard() || '' }); return; }
    if (!hookServer()) { post('clipboard', { text: '', error: 'no disponible' }); return; }
    meshserver.send({ action: 'msg', type: 'getclip', nodeid: currentNode._id, tag: CLIP_TAG });
  }

  function setControl(enabled) {
    var box = document.getElementById('DeskControl');
    if (!box || typeof toggleKvmControl !== 'function') return;
    box.checked = !!enabled;
    toggleKvmControl(); // lo guarda como preferencia de MeshCentral, igual que la casilla "Input"
  }

  window.addEventListener('message', function (event) {
    if (!parentOrigin || event.source !== window.parent || event.origin !== parentOrigin) return;
    var data = event.data;
    if (!data || data.source !== 'ourdevices') return;
    try {
      switch (data.action) {
        case 'cad': if (typeof sendCAD === 'function') { sendCAD(); } break;
        case 'keys': sendShortcut(Number(data.code)); break;
        case 'type': typeText(data.text, data.enter); break;
        case 'clipset': setRemoteClipboard(data.text); break;
        case 'clipget': getRemoteClipboard(); break;
        case 'control': setControl(data.enabled); break;
        case 'connect':
          if (kiosk) { document.documentElement.classList.add('od-kiosk'); }
          startConnecting();
          break;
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
    if (state === 'connected') { postStats(); }
  }, TICK_MS);

  // Latencia, duración y si el control está activo (para el indicador de Our Devices): solo si algo cambió.
  var lastStats = '';
  function postStats() {
    var latency = (desktop.latency && desktop.latency.current >= 0) ? desktop.latency.current : null;
    var seconds = desktop.startTime ? Math.floor((new Date() - desktop.startTime) / 1000) : 0;
    var box = document.getElementById('DeskControl');
    var control = box ? !!box.checked : true;
    var key = latency + '|' + seconds + '|' + control;
    if (key === lastStats) return;
    lastStats = key;
    post('stats', { latency: latency, seconds: seconds, control: control });
  }

  startConnecting();
})();
