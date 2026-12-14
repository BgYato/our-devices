from typing import Callable
from urllib.parse import urlparse

from PyQt6.QtCore import Qt, pyqtSignal
from PyQt6.QtWidgets import QFrame, QHBoxLayout, QLabel, QPushButton, QVBoxLayout, QWidget

from services.api import friendly_error
from ui.branding import brand_pixmap
from ui.style import load_stylesheet
from ui.tasks import run_in_background


class LoginWindow(QWidget):
    logged_in = pyqtSignal(dict, str, object, object)

    def __init__(
        self,
        auth_service,
        link_device: Callable,
        agent_running: Callable[[], bool],
        on_close: Callable[[], bool],
        web_url: str = "",
        server_label: str = "",
        on_change_server=None,
    ):
        super().__init__()
        self.auth_service = auth_service
        self._link_device = link_device
        self._agent_running = agent_running
        self._on_close = on_close
        self._disposed = False
        self._busy = False

        self.setWindowTitle("OurDevices · Iniciar sesión")
        self.setMinimumSize(760, 520)
        self.resize(960, 580)
        self.setStyleSheet(load_stylesheet("login.qss"))

        left_panel = QFrame()
        left_panel.setObjectName("leftPanel")
        left_layout = QVBoxLayout(left_panel)
        left_layout.setContentsMargins(40, 40, 40, 40)
        left_layout.setAlignment(Qt.AlignmentFlag.AlignVCenter)
        logo = QLabel()
        logo.setPixmap(brand_pixmap(64))
        title = QLabel("OurDevices")
        title.setObjectName("logoTitle")
        subtitle = QLabel(
            "Mantén a la vista el estado, el rendimiento y la ubicación de tus equipos."
        )
        subtitle.setObjectName("logoSubtitle")
        subtitle.setWordWrap(True)
        left_layout.addWidget(logo)
        left_layout.addSpacing(16)
        left_layout.addWidget(title)
        left_layout.addSpacing(6)
        left_layout.addWidget(subtitle)

        right_panel = QFrame()
        right_panel.setObjectName("rightPanel")
        form = QVBoxLayout(right_panel)
        form.setContentsMargins(48, 40, 48, 32)
        form.setSpacing(10)
        form.setAlignment(Qt.AlignmentFlag.AlignVCenter)

        heading = QLabel("Inicia sesión")
        heading.setObjectName("formTitle")
        caption = QLabel("Usa tu Cuenta bgyato para continuar de forma segura.")
        caption.setObjectName("mutedText")
        caption.setWordWrap(True)
        form.addWidget(heading)
        form.addWidget(caption)
        form.addSpacing(14)

        self.notice = QLabel()
        self.notice.setObjectName("noticeBanner")
        self.notice.setWordWrap(True)
        self.notice.hide()
        form.addWidget(self.notice)

        self.error = QLabel()
        self.error.setObjectName("errorText")
        self.error.setWordWrap(True)
        self.error.hide()
        form.addWidget(self.error)

        self.btn = QPushButton("Continuar con Cuenta bgyato")
        self.btn.setObjectName("primaryButton")
        self.btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.btn.clicked.connect(self.handle_login)
        form.addWidget(self.btn)

        self.progress = QLabel()
        self.progress.setObjectName("mutedText")
        self.progress.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.progress.setWordWrap(True)
        form.addWidget(self.progress)

        server_text = (
            server_label
            or urlparse(auth_service.api.base_url).netloc
            or auth_service.api.base_url
        )
        server = QLabel(
            f'Servidor: {server_text} · <a href="#server" style="color:#60a5fa;">Cambiar</a>'
            if on_change_server
            else f"Servidor: {server_text}"
        )
        server.setObjectName("footnote")
        server.setAlignment(Qt.AlignmentFlag.AlignCenter)
        if on_change_server:
            server.setTextInteractionFlags(Qt.TextInteractionFlag.LinksAccessibleByMouse)
            server.linkActivated.connect(lambda _: on_change_server(self))
        form.addStretch(1)
        form.addWidget(server)

        layout = QHBoxLayout(self)
        layout.setContentsMargins(18, 18, 18, 18)
        layout.setSpacing(18)
        layout.addWidget(left_panel, 2)
        layout.addWidget(right_panel, 3)

    def set_notice(self, text: str | None) -> None:
        self.notice.setText(text or "")
        self.notice.setVisible(bool(text))

    def _set_busy(self, busy: bool, message: str = "") -> None:
        self._busy = busy
        self.btn.setDisabled(busy)
        self.btn.setText("Abriendo Cuenta bgyato…" if busy else "Continuar con Cuenta bgyato")
        self.progress.setText(message)

    def handle_login(self) -> None:
        if self._busy:
            return
        self.error.hide()
        self._set_busy(True, "Completa el acceso en la ventana del navegador.")

        def task():
            token = self.auth_service.login()
            user = self.auth_service.me()
            try:
                link, link_error = self._link_device(), None
            except Exception as error:  # noqa: BLE001
                link, link_error = None, friendly_error(error)
            return user, token, link, link_error

        run_in_background(task, self._on_success, self._on_error)

    def _on_success(self, result) -> None:
        user, token, link, link_error = result
        self._set_busy(False)
        self.logged_in.emit(user, token, link, link_error)

    def _on_error(self, error: Exception) -> None:
        self._set_busy(False)
        self.error.setText(friendly_error(error))
        self.error.show()

    def dispose(self) -> None:
        self._disposed = True
        self.close()
        self.deleteLater()

    def closeEvent(self, event):
        if self._disposed:
            event.accept()
            return
        if self._on_close():
            self.hide()
            event.ignore()
            return
        event.accept()
