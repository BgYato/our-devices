from PyQt6.QtWidgets import (
    QWidget,
    QLabel,
    QPushButton,
    QVBoxLayout,
    QHBoxLayout,
    QMessageBox,
)
from PyQt6.QtCore import QThread, pyqtSignal, Qt
from utils.resources import bundled_path


class LoginWorker(QThread):
    logged_in = pyqtSignal(dict, str)
    failed = pyqtSignal(str)

    def __init__(self, auth_service):
        super().__init__()
        self.auth_service = auth_service

    def run(self):
        try:
            token = self.auth_service.login()
            user = self.auth_service.me()
            self.logged_in.emit(user, token)
        except Exception as error:
            self.failed.emit(str(error))


class LoginWindow(QWidget):
    logged_in = pyqtSignal(dict, str)

    def __init__(self, auth_service):
        super().__init__()
        self.auth_service = auth_service
        self.setWindowTitle("OurDevices - Login")
        self.resize(960, 540)  # 🔥 Tamaño más amplio, buena relación 16:9
        self.setMinimumSize(900, 520)

        # Cargar estilos externos
        with open(bundled_path("assets/styles/login.qss"), "r", encoding="utf-8") as f:
            self.setStyleSheet(f.read())

        # Panel Izquierdo (logo/nombre)
        self.left_panel = QWidget()
        left_layout = QVBoxLayout()
        left_layout.setAlignment(Qt.AlignmentFlag.AlignCenter)

        title = QLabel("OurDevices")
        title.setObjectName("logoTitle")
        subtitle = QLabel("Controla y gestiona tus dispositivos con facilidad 🚀")
        subtitle.setObjectName("logoSubtitle")
        subtitle.setWordWrap(True)

        left_layout.addWidget(title)
        left_layout.addSpacing(8)
        left_layout.addWidget(subtitle)
        self.left_panel.setLayout(left_layout)

        # Panel Derecho (login form)
        self.right_panel = QWidget()
        form_layout = QVBoxLayout()
        form_layout.setAlignment(Qt.AlignmentFlag.AlignVCenter)

        self.lbl_id = QLabel("Inicia sesión con tu cuenta centralizada.")
        self.lbl_id.setWordWrap(True)
        self.btn = QPushButton("Continuar con Cuenta bgyato")
        self.btn.clicked.connect(self.handle_login)
        self.btn.setCursor(Qt.CursorShape.PointingHandCursor)

        self.loading = QLabel("")
        self.loading.setAlignment(Qt.AlignmentFlag.AlignCenter)

        form_layout.addWidget(self.lbl_id)
        form_layout.addWidget(self.lbl_id)
        form_layout.addSpacing(10)
        form_layout.addWidget(self.btn)
        form_layout.addSpacing(8)
        form_layout.addWidget(self.loading)
        self.right_panel.setLayout(form_layout)

        # Layout general
        layout = QHBoxLayout()
        layout.addWidget(self.left_panel, 2)
        layout.addWidget(self.right_panel, 3)
        self.setLayout(layout)

    # ----
    def set_loading(self, is_loading: bool):
        self.btn.setDisabled(is_loading)
        self.loading.setText("Abriendo el navegador..." if is_loading else "")

    def handle_login(self):
        self.set_loading(True)
        self.worker = LoginWorker(self.auth_service)
        self.worker.logged_in.connect(self._on_logged_in)
        self.worker.failed.connect(self._on_failed)
        self.worker.start()

    def _on_logged_in(self, user: dict, token: str):
        self.set_loading(False)
        self.logged_in.emit(user, token)

    def _on_failed(self, message: str):
        self.set_loading(False)
        QMessageBox.critical(self, "Error", f"No se pudo iniciar sesión.\n{message}")
