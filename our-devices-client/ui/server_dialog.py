"""Selector avanzado del servidor: producción, Docker local, desarrollo local o una URL propia."""

import requests
from PyQt6.QtCore import Qt
from PyQt6.QtWidgets import (
    QButtonGroup,
    QDialog,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QPushButton,
    QRadioButton,
    QVBoxLayout,
)

from ui.tasks import run_in_background
from utils import server_config
from utils.server_config import CUSTOM, ServerConfig

_STYLE = """
QDialog { background: #0f172a; }
QLabel { color: #cbd5e1; font-size: 13px; }
QLabel#dialogTitle { color: #f8fafc; font-size: 17px; font-weight: 700; }
QLabel#hint { color: #94a3b8; font-size: 12px; }
QLabel#warning { color: #fcd34d; font-size: 12px; }
QLabel#result { font-size: 12px; }
QRadioButton { color: #e2e8f0; font-size: 13px; spacing: 8px; padding: 3px 0; }
QLineEdit {
    background: #020617; color: #e2e8f0; border: 1px solid #334155; border-radius: 8px;
    padding: 7px 9px; font-size: 13px;
}
QLineEdit:focus { border-color: #3b82f6; }
QLineEdit:disabled { color: #64748b; }
QPushButton {
    background: #1e293b; color: #e2e8f0; border: 1px solid #334155; border-radius: 8px;
    padding: 7px 14px; font-size: 13px;
}
QPushButton:hover { border-color: #60a5fa; }
QPushButton#primary { background: #2563eb; border-color: #2563eb; color: white; font-weight: 600; }
QPushButton#primary:disabled { background: #1e3a8a; border-color: #1e3a8a; color: #94a3b8; }
"""


def _check_server(api_url: str) -> str:
    """Comprueba que en esa dirección responda la API de OurDevices."""
    try:
        response = requests.get(f"{api_url}/devices/me", timeout=5)
    except requests.RequestException:
        raise ConnectionError("No responde. Revisa la dirección y que el servidor esté encendido.")
    # Sin sesión, la API responde 401/403: confirma que es OurDevices y que está viva.
    if response.status_code in (401, 403):
        return "Conexión correcta: la API de OurDevices responde."
    raise ConnectionError(
        f"Respondió con el estado {response.status_code}: probablemente no es la API de OurDevices."
    )


class ServerDialog(QDialog):
    """Devuelve el ServerConfig elegido en `selected` si se acepta con un servidor distinto."""

    def __init__(self, current: ServerConfig, signed_in: bool, parent=None):
        super().__init__(parent)
        self.setWindowTitle("Servidor")
        self.setStyleSheet(_STYLE)
        self.setMinimumWidth(460)
        self.current = current
        self.selected: ServerConfig | None = None

        layout = QVBoxLayout(self)
        layout.setContentsMargins(22, 20, 22, 18)
        layout.setSpacing(8)
        title = QLabel("Servidor de OurDevices")
        title.setObjectName("dialogTitle")
        layout.addWidget(title)
        hint = QLabel("Opción avanzada: a qué servidor envía su estado este equipo.")
        hint.setObjectName("hint")
        hint.setWordWrap(True)
        layout.addWidget(hint)
        layout.addSpacing(6)

        self.group = QButtonGroup(self)
        self.buttons: dict[str, QRadioButton] = {}
        for name, label, api_url in server_config.choices():
            button = QRadioButton(f"{label}  ·  {api_url}")
            self.group.addButton(button)
            self.buttons[name] = button
            layout.addWidget(button)
        custom = QRadioButton("Personalizado")
        self.group.addButton(custom)
        self.buttons[CUSTOM] = custom
        layout.addWidget(custom)
        self.custom_url = QLineEdit()
        self.custom_url.setPlaceholderText("https://mi-servidor.com o http://192.168.1.50:8081")
        layout.addWidget(self.custom_url)

        selected = self.buttons.get(current.environment) or self.buttons[CUSTOM]
        selected.setChecked(True)
        if current.environment == CUSTOM:
            self.custom_url.setText(current.api_url)

        if signed_in:
            warning = QLabel(
                "Al cambiar de servidor se cierra la sesión y este equipo se desvincula: "
                "tendrás que iniciar sesión con una cuenta de ese servidor."
            )
            warning.setObjectName("warning")
            warning.setWordWrap(True)
            layout.addSpacing(6)
            layout.addWidget(warning)

        self.result_label = QLabel("")
        self.result_label.setObjectName("result")
        self.result_label.setWordWrap(True)
        layout.addWidget(self.result_label)

        buttons = QHBoxLayout()
        self.test_button = QPushButton("Probar conexión")
        self.test_button.clicked.connect(self._test)
        buttons.addWidget(self.test_button)
        buttons.addStretch(1)
        cancel = QPushButton("Cancelar")
        cancel.clicked.connect(self.reject)
        buttons.addWidget(cancel)
        self.apply_button = QPushButton("Usar este servidor")
        self.apply_button.setObjectName("primary")
        self.apply_button.setDefault(True)
        self.apply_button.clicked.connect(self._apply)
        buttons.addWidget(self.apply_button)
        layout.addSpacing(8)
        layout.addLayout(buttons)

        self.group.buttonToggled.connect(lambda *_: self._refresh())
        self.custom_url.textChanged.connect(lambda *_: self._refresh())
        self._refresh()

    def _choice(self) -> tuple[str, str]:
        name = next(key for key, button in self.buttons.items() if button.isChecked())
        return name, self.custom_url.text()

    def _candidate(self) -> ServerConfig | None:
        name, url = self._choice()
        if name == CUSTOM:
            if not server_config.is_valid_url(url):
                return None
            url = server_config.normalize_url(url)
            return ServerConfig(CUSTOM, "Personalizado", url, url)
        return next(
            (
                ServerConfig(key, label, api_url, api_url)
                for key, label, api_url in server_config.choices()
                if key == name
            ),
            None,
        )

    def _refresh(self) -> None:
        name, _ = self._choice()
        self.custom_url.setEnabled(name == CUSTOM)
        candidate = self._candidate()
        self.test_button.setEnabled(candidate is not None)
        self.apply_button.setEnabled(candidate is not None)
        self.result_label.setText("")
        if name == CUSTOM and candidate is None and self.custom_url.text().strip():
            self._show_result("Escribe una dirección válida, por ejemplo https://mi-servidor.com.", ok=False)

    def _show_result(self, text: str, ok: bool) -> None:
        self.result_label.setStyleSheet(f"color: {'#6ee7b7' if ok else '#fca5a5'};")
        self.result_label.setText(text)

    def _test(self) -> None:
        candidate = self._candidate()
        if not candidate:
            return
        self.test_button.setEnabled(False)
        self._show_result("Probando…", ok=True)

        def done(message: str) -> None:
            self.test_button.setEnabled(True)
            self._show_result(message, ok=True)

        def failed(error: Exception) -> None:
            self.test_button.setEnabled(True)
            self._show_result(str(error), ok=False)

        run_in_background(lambda: _check_server(candidate.api_url), done, failed)

    def _apply(self) -> None:
        name, url = self._choice()
        if self._candidate() is None:
            return
        chosen = server_config.save_choice(name, url)
        if chosen.api_url == self.current.api_url and chosen.web_url == self.current.web_url:
            self.reject()  # mismo servidor: nada que cambiar
            return
        self.selected = chosen
        self.accept()
