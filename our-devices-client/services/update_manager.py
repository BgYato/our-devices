"""Busca, descarga e instala actualizaciones del cliente (services/updater.py) sin bloquear la interfaz."""

from __future__ import annotations

import logging
import threading

from PyQt6.QtCore import QObject, QTimer, pyqtSignal

from services import updater
from services.updater import UpdateError, UpdateInfo

logger = logging.getLogger(__name__)

FIRST_CHECK_MS = 2 * 60 * 1000  # tras arrancar: deja que el agente envíe primero
CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000


class UpdateManager(QObject):
    """
    Estados (state_changed): "idle", "checking", "up_to_date", "downloading", "ready" (descargada y
    verificada, lista para instalar), "installing", "error" y "unsupported" (desde el código fuente:
    se informa la versión nueva, pero no se instala).

    Con la ventana cerrada y la instalación automática activada, instala en cuanto la descarga está
    lista. Con la ventana abierta, espera a que el usuario pulse «Reiniciar y actualizar».
    """

    state_changed = pyqtSignal(str, str)  # estado, detalle legible
    update_ready = pyqtSignal(object)  # UpdateInfo
    install_requested = pyqtSignal(bool)  # True: al reabrir, quedarse en la bandeja

    _checked = pyqtSignal(object, object, bool)  # UpdateInfo | None, error | None, manual
    _downloaded = pyqtSignal(object, object, object)  # UpdateInfo, carpeta nueva | None, error | None

    def __init__(self, web_url: str, current_version: str, preferences, window_visible, parent=None):
        super().__init__(parent)
        self.web_url = web_url
        self.current_version = current_version
        self.preferences = preferences
        self._window_visible = window_visible  # callable -> bool
        self.state = "idle"
        self.detail = ""
        self.available: UpdateInfo | None = None
        self._staged = None
        self._busy = False
        self._checked.connect(self._on_checked)
        self._downloaded.connect(self._on_downloaded)
        self._timer = QTimer(self)
        self._timer.timeout.connect(lambda: self.check(manual=False))

    def start(self) -> None:
        updater.cleanup(self.current_version)
        QTimer.singleShot(FIRST_CHECK_MS, lambda: self.check(manual=False))
        self._timer.start(CHECK_INTERVAL_MS)

    def set_web_url(self, web_url: str) -> None:
        self.web_url = web_url

    # ---- Búsqueda ---------------------------------------------------------------------------

    def check(self, manual: bool = True) -> None:
        if self._busy or self.state in ("installing",):
            return
        if self.state == "ready" and not manual:
            self._maybe_install()
            return
        self._busy = True
        self._set_state("checking", "Buscando actualizaciones…")
        web_url, current = self.web_url, self.current_version

        def work():
            try:
                self._checked.emit(updater.check(web_url, current), None, manual)
            except UpdateError as error:
                self._checked.emit(None, error, manual)
            except Exception as error:  # noqa: BLE001 - nunca debe tumbar la app
                logger.exception("Error inesperado al buscar actualizaciones.")
                self._checked.emit(None, UpdateError("Error inesperado al buscar actualizaciones."), manual)

        threading.Thread(target=work, name="update-check", daemon=True).start()

    def _on_checked(self, info: UpdateInfo | None, error: UpdateError | None, manual: bool) -> None:
        if error:
            self._busy = False
            logger.info("Actualizaciones: %s", error)
            self._set_state("error", str(error))
            return
        if info is None:
            self._busy = False
            self._set_state("up_to_date", f"Tienes la última versión ({self.current_version}).")
            return
        self.available = info
        if not updater.can_install():
            self._busy = False
            self._set_state("unsupported", f"Hay una versión nueva ({info.version}): se instala en la versión empaquetada.")
            return
        self._download(info)

    # ---- Descarga ---------------------------------------------------------------------------

    def _download(self, info: UpdateInfo) -> None:
        self._set_state("downloading", f"Descargando la versión {info.version}…")

        def work():
            try:
                archive = updater.download(info)
                self._downloaded.emit(info, updater.extract(archive, info.version), None)
            except UpdateError as error:
                self._downloaded.emit(info, None, error)
            except Exception:  # noqa: BLE001
                logger.exception("Error inesperado al descargar la actualización.")
                self._downloaded.emit(info, None, UpdateError("Error inesperado al descargar la actualización."))

        threading.Thread(target=work, name="update-download", daemon=True).start()

    def _on_downloaded(self, info: UpdateInfo, staged, error: UpdateError | None) -> None:
        self._busy = False
        if error:
            logger.warning("Actualización %s: %s", info.version, error)
            self._set_state("error", str(error))
            return
        self._staged = staged
        self._set_state("ready", f"La versión {info.version} está lista para instalarse.")
        self.update_ready.emit(info)
        self._maybe_install()

    # ---- Instalación ------------------------------------------------------------------------

    def _maybe_install(self) -> None:
        if self.preferences.auto_update and not self._window_visible():
            self.install(background=True)

    def install(self, background: bool = False) -> None:
        """Lanza el instalador y pide cerrar la app (install_requested)."""
        if self.state != "ready" or not self._staged:
            return
        try:
            updater.launch_installer(self._staged, background)
        except UpdateError as error:
            self._set_state("error", str(error))
            return
        except OSError as error:
            logger.exception("No se pudo lanzar el instalador.")
            self._set_state("error", f"No se pudo iniciar la instalación: {error}")
            return
        self._set_state("installing", "Instalando la actualización: OurDevices se reiniciará en unos segundos.")
        self.install_requested.emit(background)

    def _set_state(self, state: str, detail: str) -> None:
        self.state, self.detail = state, detail
        self.state_changed.emit(state, detail)
