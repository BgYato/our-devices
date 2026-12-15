"""Icono de la bandeja del sistema. Vive mientras la app corre, haya o no ventanas abiertas."""

from PyQt6.QtCore import QObject, pyqtSignal
from PyQt6.QtGui import QAction
from PyQt6.QtWidgets import QMenu, QSystemTrayIcon

from ui.branding import brand_icon

STATUS_TEXT = {
    "starting": "Conectando…",
    "syncing": "Enviando el estado de este equipo",
    "error": "Sin conexión: se reintentará",
    "paused": "Envío en pausa",
    "unlinked": "Este equipo no está vinculado",
    "stopped": "Sin enviar datos",
}


class TrayController(QObject):
    open_requested = pyqtSignal()
    open_web_requested = pyqtSignal()
    pause_toggled = pyqtSignal(bool)  # True = pausar
    quit_requested = pyqtSignal()
    update_requested = pyqtSignal()

    def __init__(self, parent=None):
        super().__init__(parent)
        self.available = QSystemTrayIcon.isSystemTrayAvailable()
        self._icon: QSystemTrayIcon | None = None
        self._background_notice_shown = False
        self._state = "stopped"
        if not self.available:
            return

        self._icon = QSystemTrayIcon(brand_icon("stopped"), self)
        self._icon.setToolTip("OurDevices")
        self._menu = QMenu()

        # Primera línea del menú: el estado, como texto (no se puede pulsar).
        self._status_action = QAction(STATUS_TEXT["stopped"], self._menu)
        self._status_action.setEnabled(False)
        self._pause_action = QAction("Pausar envío", self._menu)
        self._pause_action.triggered.connect(lambda: self.pause_toggled.emit(self._state != "paused"))
        open_action = QAction("Abrir OurDevices", self._menu)
        open_action.triggered.connect(self.open_requested.emit)
        web_action = QAction("Abrir panel web", self._menu)
        web_action.triggered.connect(self.open_web_requested.emit)
        # Solo visible cuando hay una actualización descargada y lista.
        self._update_action = QAction("", self._menu)
        self._update_action.setVisible(False)
        self._update_action.triggered.connect(self.update_requested.emit)
        quit_action = QAction("Salir de OurDevices", self._menu)
        quit_action.triggered.connect(self.quit_requested.emit)

        self._menu.addAction(self._status_action)
        self._menu.addAction(self._pause_action)
        self._menu.addSeparator()
        self._menu.addAction(open_action)
        self._menu.addAction(web_action)
        self._menu.addAction(self._update_action)
        self._menu.addSeparator()
        self._menu.addAction(quit_action)
        self._icon.setContextMenu(self._menu)
        self._icon.activated.connect(self._on_activated)
        self._icon.show()
        self.set_state("stopped", "")

    def _on_activated(self, reason):
        if reason in (
            QSystemTrayIcon.ActivationReason.Trigger,
            QSystemTrayIcon.ActivationReason.DoubleClick,
        ):
            self.open_requested.emit()

    def set_state(self, state: str, detail: str) -> None:
        self._state = state
        if not self._icon:
            return
        status = STATUS_TEXT.get(state, "")
        self._icon.setIcon(brand_icon(state))
        self._icon.setToolTip(f"OurDevices · {status}" + (f"\n{detail}" if detail and state == "error" else ""))
        self._status_action.setText(f"● {status}")
        self._pause_action.setText("Reanudar envío" if state == "paused" else "Pausar envío")
        # Sin equipo vinculado no hay nada que pausar.
        self._pause_action.setEnabled(state not in ("unlinked", "stopped"))

    def set_update_available(self, version: str | None) -> None:
        """Muestra u oculta «Actualizar a la versión X» en el menú."""
        if not self._icon:
            return
        self._update_action.setText(f"Actualizar a la versión {version}" if version else "")
        self._update_action.setVisible(bool(version))

    def notify(self, title: str, message: str, warning: bool = False) -> None:
        if self._icon:
            icon = (
                QSystemTrayIcon.MessageIcon.Warning if warning else QSystemTrayIcon.MessageIcon.Information
            )
            self._icon.showMessage(title, message, icon, 6000)

    def notify_running_in_background(self) -> None:
        """Solo la primera vez por sesión: avisar que cerrar la ventana no apaga el agente."""
        if self._background_notice_shown:
            return
        self._background_notice_shown = True
        self.notify(
            "OurDevices sigue activo",
            "Este equipo sigue enviando su estado. Abre el icono de la bandeja para volver "
            "o elige «Salir» para detenerlo.",
        )

    def hide(self) -> None:
        if self._icon:
            self._icon.hide()
