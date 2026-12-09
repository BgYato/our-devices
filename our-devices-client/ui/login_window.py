from typing import Callable
from urllib.parse import urlparse

from PyQt6.QtCore import Qt, QUrl, pyqtSignal
from PyQt6.QtGui import QAction, QDesktopServices
from PyQt6.QtWidgets import (
    QFrame,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

from services.api import ApiError, friendly_error
from ui.branding import brand_pixmap
from ui.style import load_stylesheet
from ui.tasks import run_in_background


class LoginWindow(QWidget):
    # usuario, token, LinkResult | None, mensaje de error al vincular | None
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
        self._web_url = web_url.rstrip("/")
        self._disposed = False
        self._busy = False

        self.setWindowTitle("OurDevices · Iniciar sesión")
        self.setMinimumSize(760, 520)
        self.resize(960, 580)
        self.setStyleSheet(load_stylesheet("login.qss"))

        # Panel izquierdo: marca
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

        # Panel derecho: formulario
        right_panel = QFrame()
        right_panel.setObjectName("rightPanel")
        form = QVBoxLayout(right_panel)
        form.setContentsMargins(48, 40, 48, 32)
        form.setSpacing(8)
        form.setAlignment(Qt.AlignmentFlag.AlignVCenter)

        heading = QLabel("Inicia sesión")
        heading.setObjectName("formTitle")
        caption = QLabel("Usa la misma cuenta de la web y la app móvil.")
        caption.setObjectName("mutedText")
        form.addWidget(heading)
        form.addWidget(caption)
        form.addSpacing(14)

        self.notice = QLabel()
        self.notice.setObjectName("noticeBanner")
        self.notice.setWordWrap(True)
        self.notice.hide()
        form.addWidget(self.notice)

        id_label = QLabel("Correo o nombre de usuario")
        self.input_id = QLineEdit()
        self.input_id.setPlaceholderText("tu-correo@dominio.com")
        id_label.setBuddy(self.input_id)

        pw_label = QLabel("Contraseña")
        self.input_pw = QLineEdit()
        self.input_pw.setEchoMode(QLineEdit.EchoMode.Password)
        self.input_pw.setPlaceholderText("Tu contraseña")
        pw_label.setBuddy(self.input_pw)
        self._toggle_pw = QAction("Mostrar", self.input_pw)
        self._toggle_pw.setToolTip("Mostrar u ocultar la contraseña")
        self._toggle_pw.triggered.connect(self._toggle_password)
        self.input_pw.addAction(self._toggle_pw, QLineEdit.ActionPosition.TrailingPosition)

        # Enter en cualquiera de los dos campos inicia sesión.
        self.input_id.returnPressed.connect(self.handle_login)
        self.input_pw.returnPressed.connect(self.handle_login)
        self.input_id.textChanged.connect(self._clear_error)
        self.input_pw.textChanged.connect(self._clear_error)

        form.addWidget(id_label)
        form.addWidget(self.input_id)
        form.addSpacing(6)
        form.addWidget(pw_label)
        form.addWidget(self.input_pw)

        self.error = QLabel()
        self.error.setObjectName("errorText")
        self.error.setWordWrap(True)
        self.error.hide()
        form.addSpacing(6)
        form.addWidget(self.error)

        self.btn = QPushButton("Iniciar sesión")
        self.btn.setObjectName("primaryButton")
        self.btn.setCursor(Qt.CursorShape.PointingHandCursor)
        self.btn.clicked.connect(self.handle_login)
        form.addSpacing(10)
        form.addWidget(self.btn)

        self.progress = QLabel()
        self.progress.setObjectName("mutedText")
        self.progress.setAlignment(Qt.AlignmentFlag.AlignCenter)
        form.addWidget(self.progress)

        if self._web_url:
            register = QLabel(
                f'¿No tienes cuenta? <a href="{self._web_url}/register">Créala en la web</a>'
            )
            register.setObjectName("linkText")
            register.setAlignment(Qt.AlignmentFlag.AlignCenter)
            register.setTextInteractionFlags(Qt.TextInteractionFlag.LinksAccessibleByMouse)
            register.linkActivated.connect(lambda url: QDesktopServices.openUrl(QUrl(url)))
            form.addSpacing(8)
            form.addWidget(register)

        server_text = server_label or urlparse(auth_service.api.base_url).netloc or auth_service.api.base_url
        server = QLabel(
            f'Servidor: {server_text} · <a href="#server" style="color:#60a5fa;">Cambiar</a>'
            if on_change_server else f"Servidor: {server_text}"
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

        self.input_id.setFocus()

    # ---- Estado ---------------------------------------------------------------------------

    def set_notice(self, text: str | None) -> None:
        self.notice.setText(text or "")
        self.notice.setVisible(bool(text))

    def _toggle_password(self) -> None:
        hidden = self.input_pw.echoMode() == QLineEdit.EchoMode.Password
        self.input_pw.setEchoMode(QLineEdit.EchoMode.Normal if hidden else QLineEdit.EchoMode.Password)
        self._toggle_pw.setText("Ocultar" if hidden else "Mostrar")

    def _show_error(self, message: str) -> None:
        self.error.setText(message)
        self.error.show()

    def _clear_error(self) -> None:
        self.error.hide()

    def _set_busy(self, busy: bool, message: str = "") -> None:
        self._busy = busy
        self.input_id.setDisabled(busy)
        self.input_pw.setDisabled(busy)
        self.btn.setDisabled(busy)
        self.btn.setText("Conectando…" if busy else "Iniciar sesión")
        self.progress.setText(message)

    # ---- Inicio de sesión -----------------------------------------------------------------

    def handle_login(self) -> None:
        if self._busy:
            return
        identifier = self.input_id.text().strip()
        password = self.input_pw.text()
        if not identifier or not password:
            self._show_error("Escribe tu correo o usuario y tu contraseña.")
            (self.input_id if not identifier else self.input_pw).setFocus()
            return

        self._clear_error()
        self._set_busy(True, "Verificando tu cuenta…")

        def task():
            token = self.auth_service.login(identifier, password)
            user = self.auth_service.me()
            # La vinculación no debe impedir entrar: si falla, el panel lo muestra y ofrece reintentar.
            try:
                link, link_error = self._link_device(), None
            except Exception as error:  # noqa: BLE001
                link, link_error = None, friendly_error(error)
            return user, token, link, link_error

        run_in_background(task, self._on_success, self._on_error)

    def _on_success(self, result) -> None:
        user, token, link, link_error = result
        self._set_busy(False)
        self.input_pw.clear()
        self.logged_in.emit(user, token, link, link_error)

    def _on_error(self, error: Exception) -> None:
        self._set_busy(False)
        if isinstance(error, ApiError) and error.status == 401:
            message = "El correo, el usuario o la contraseña no son correctos."
        else:
            message = friendly_error(error)
        self._show_error(message)
        self.input_pw.selectAll()
        self.input_pw.setFocus()

    # ---- Ciclo de vida --------------------------------------------------------------------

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
