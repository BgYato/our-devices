// Our Devices: MeshCentral carga este archivo en todas sus páginas (sustituye al custom.js vacío).
// Con ?odconnect=1, que añade la web de Our Devices al abrir el escritorio en su iframe, pulsa
// "Conectar" en cuanto el equipo está listo, para no quedarse en la pantalla negra de "Desconectado".
// Solo hace lo que el usuario podría hacer con ese botón: los permisos y el consentimiento del grupo siguen aplicando.
(function () {
  'use strict';
  var params;
  try { params = new URLSearchParams(window.location.search); } catch (e) { return; }
  if (params.get('odconnect') !== '1') return;

  var attempts = 0;
  var timer = setInterval(function () {
    attempts += 1;
    if (attempts > 60) { clearInterval(timer); return; } // 30 s: el agente no está o no admite escritorio
    try {
      // Variables y funciones globales de la página del equipo de MeshCentral (default.handlebars).
      if (typeof xxcurrentView === 'undefined' || xxcurrentView !== 11 || !currentNode) return;
      var button = document.getElementById('connectbutton1');
      if (!button || button.disabled || typeof connectDesktop !== 'function') return;
      clearInterval(timer);
      connectDesktop(null, 1);
    } catch (e) { /* la página aún no terminó de cargar */ }
  }, 500);
})();
