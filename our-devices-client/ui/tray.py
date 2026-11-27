"""Icono de la bandeja del sistema. Vive mientras la app corre, haya o no ventanas abiertas."""

from PyQt6.QtCore import QObject, pyqtSignal
from PyQt6.QtGui import QAction
from PyQt6.QtWidgets import QMenu, QSystemTrayIcon

from ui.branding import brand_icon


class TrayController(QObject):
    open_requested = pyqtSignal()
    quit_requested = pyqtSignal()

    def __init__(self, parent=None):
        super().__init__(parent)
        self.available = QSystemTrayIcon.isSystemTrayAvailable()
        self._icon: QSystemTrayIcon | None = None
        self._background_notice_shown = False
        if not self.available:
            return

        self._icon = QSystemTrayIcon(brand_icon("stopped"), self)
        self._icon.setToolTip("OurDevices")
        self._menu = QMenu()
        open_action = QAction("Abrir OurDevices", self._menu)
        open_action.triggered.connect(self.open_requested.emit)
        quit_action = QAction("Salir de OurDevices", self._menu)
        quit_action.triggered.connect(self.quit_requested.emit)
        self._menu.addAction(open_action)
        self._menu.addSeparator()
        self._menu.addAction(quit_action)
        self._icon.setContextMenu(self._menu)
        self._icon.activated.connect(self._on_activated)
        self._icon.show()

    def _on_activated(self, reason):
        if reason in (
            QSystemTrayIcon.ActivationReason.Trigger,
            QSystemTrayIcon.ActivationReason.DoubleClick,
        ):
            self.open_requested.emit()

    def set_state(self, state: str, tooltip: str) -> None:
        if self._icon:
            self._icon.setIcon(brand_icon(state))
            self._icon.setToolTip(f"OurDevices\n{tooltip}")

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
