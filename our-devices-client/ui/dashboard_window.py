"""
Ventana principal. Está organizada alrededor de lo que hace la app en este PC:

  1. «Este equipo»: si está enviando su estado, cuándo fue el último envío, qué comparte y
     sus métricas.
  2. «Mis otros dispositivos»: una lista compacta; el detalle completo vive en la web.
  3. Configuración: privacidad, comportamiento y acerca de.
"""

import logging
import platform
import socket
from datetime import datetime

from PyQt6.QtCore import QSize, Qt, QTimer, QUrl
from PyQt6.QtGui import QDesktopServices
from PyQt6.QtWidgets import (
    QCheckBox,
    QFrame,
    QGridLayout,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMenu,
    QMessageBox,
    QProgressBar,
    QPushButton,
    QScrollArea,
    QStackedWidget,
    QToolButton,
    QVBoxLayout,
    QWidget,
)

from services import meshagent
from services.api import ApiError, friendly_error, is_unauthorized
from services.location import LocationService, LocationUnavailableError
from ui.branding import brand_pixmap
from ui.style import load_stylesheet
from ui.tasks import run_in_background
from utils import autostart
from utils.formatting import NETWORK_LABELS, format_gb, format_percent, format_relative
from utils.paths import logs_dir
from version import APP_VERSION

logger = logging.getLogger(__name__)

DEVICE_LIST_REFRESH_MS = 60_000
RELATIVE_TIME_REFRESH_MS = 10_000

# Texto, detalle por defecto y tono de la píldora de estado de «Este equipo».
AGENT_STATES = {
    "starting": ("Conectando…", "Enviando el primer reporte de este equipo.", "info"),
    "syncing": ("Enviando su estado", "Tu cuenta ve este equipo en línea.", "ok"),
    "error": ("Sin conexión", "No se pudo enviar el estado; se reintentará solo.", "warn"),
    "paused": ("En pausa", "Este equipo no envía su estado y aparece desconectado.", "muted"),
    "unlinked": ("Sin vincular", "Este equipo no está vinculado a tu cuenta.", "danger"),
    "stopped": ("Detenido", "Este equipo no está enviando su estado.", "muted"),
}


def _label(text: str = "", name: str | None = None, wrap: bool = False) -> QLabel:
    label = QLabel(text)
    label.setTextFormat(Qt.TextFormat.PlainText)
    if name:
        label.setObjectName(name)
    label.setWordWrap(wrap)
    return label


def _battery_caption(telemetry: dict) -> str:
    if telemetry.get("batteryCharging"):
        return "Cargando"
    minutes = telemetry.get("batteryMinutesLeft")
    if minutes is None:
        return "Con batería" if telemetry.get("batteryCharging") is False else ""
    hours, rest = divmod(int(minutes), 60)
    return f"Quedan {hours} h {rest} min" if hours else f"Quedan {rest} min"


def _repolish(widget: QWidget) -> None:
    widget.style().unpolish(widget)
    widget.style().polish(widget)


def _is_online(device: dict) -> bool:
    status = device.get("status")
    return status.lower() == "online" if isinstance(status, str) else bool(device.get("isOnline"))


def _device_name(device: dict) -> str:
    return device.get("customName") or device.get("name") or device.get("hostname") or "Sin nombre"


class MetricTile(QFrame):
    """Valor grande con barra (CPU, memoria, disco, batería)."""

    def __init__(self, title: str):
        super().__init__()
        self.setObjectName("metricTile")
        layout = QVBoxLayout(self)
        layout.setContentsMargins(14, 12, 14, 12)
        layout.setSpacing(6)
        layout.addWidget(_label(title.upper(), "metricTitle"))
        self.value = _label("—", "metricValue")
        layout.addWidget(self.value)
        self.caption = _label("", "metricCaption")
        self.caption.hide()
        layout.addWidget(self.caption)
        self.bar = QProgressBar()
        self.bar.setObjectName("metricBar")
        self.bar.setRange(0, 100)
        self.bar.setTextVisible(False)
        self.bar.setFixedHeight(6)
        layout.addWidget(self.bar)

    def set_value(self, text: str | None, percent: float | None = None, caption: str = "", warn_above=None):
        self.value.setText(text or "Sin datos")
        self.caption.setText(caption)
        self.caption.setVisible(bool(caption))
        self.bar.setValue(0 if percent is None else max(0, min(100, round(percent))))
        high = warn_above is not None and percent is not None and percent >= warn_above
        self.bar.setProperty("level", "high" if high else "")
        _repolish(self.bar)


class DeviceRow(QWidget):
    """Fila de «Mis otros dispositivos». Pulsar en cualquier parte abre su detalle en la web."""

    def __init__(self, device: dict, on_open, on_connect):
        super().__init__()
        self.setObjectName("deviceRow")
        # Sin esto, un QWidget simple ignora el fondo de la hoja de estilos (resaltado al pasar el ratón).
        self.setAttribute(Qt.WidgetAttribute.WA_StyledBackground, True)
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setToolTip("Ver este dispositivo en la web")
        self._open = lambda: on_open(device)
        online = _is_online(device)
        layout = QHBoxLayout(self)
        layout.setContentsMargins(12, 10, 10, 10)
        layout.setSpacing(12)

        dot = QLabel()
        dot.setObjectName("statusDot")
        dot.setProperty("online", online)
        dot.setFixedSize(10, 10)
        layout.addWidget(dot, 0, Qt.AlignmentFlag.AlignVCenter)

        text = QVBoxLayout()
        text.setSpacing(2)
        type_label = device.get("deviceTypeName") or "Dispositivo"
        status = (
            "En línea"
            if online
            else f"Desconectado · {format_relative(device.get('lastSeen'), 'sin señal registrada')}"
        )
        text.addWidget(_label(_device_name(device), "rowTitle"))
        text.addWidget(_label(f"{type_label} · {status}", "rowCaption"))
        layout.addLayout(text, 1)

        if device.get("remoteAccessEnabled"):
            connect_button = QPushButton("Conectar")
            connect_button.setObjectName("ghostButton")
            connect_button.setCursor(Qt.CursorShape.PointingHandCursor)
            connect_button.setToolTip("Abrir el escritorio remoto de este equipo en el navegador")
            connect_button.clicked.connect(lambda: on_connect(device))
            layout.addWidget(connect_button)

        open_button = QPushButton("Ver en la web")
        open_button.setObjectName("ghostButton")
        open_button.setCursor(Qt.CursorShape.PointingHandCursor)
        open_button.clicked.connect(lambda: on_open(device))
        layout.addWidget(open_button)

    def mouseReleaseEvent(self, event):
        # Los botones consumen su propio clic; aquí llegan los del resto de la fila.
        if event.button() == Qt.MouseButton.LeftButton and self.rect().contains(event.position().toPoint()):
            self._open()
        super().mouseReleaseEvent(event)


class DashboardWindow(QWidget):
    def __init__(
        self,
        user: dict,
        devices_service,
        specs_service,
        runtime,
        preferences,
        web_url: str,
        tray_available: bool,
        on_logout,
        on_session_expired,
        on_link_requested,
        on_close,
        on_toggle_pause=None,
        server_label: str = "",
        on_change_server=None,
        update_manager=None,
    ):
        super().__init__()
        self.user = user
        self.devices_service = devices_service
        self.specs_service = specs_service
        self.runtime = runtime
        self.preferences = preferences
        self.web_url = web_url.rstrip("/")
        self.server_label = server_label
        self._on_change_server = on_change_server
        self.updates = update_manager
        self._tray_available = tray_available
        self.on_logout = on_logout
        self.on_session_expired = on_session_expired
        self.on_link_requested = on_link_requested
        self.on_toggle_pause = on_toggle_pause or (lambda paused: None)
        self.on_close = on_close

        self.device_id: str | None = runtime.device_id
        self.devices: list[dict] = []
        self.this_device: dict | None = None
        self.this_specs: dict | None = None
        self._specs_requested_for: str | None = None
        self._list_updated_at: datetime | None = None
        self._refreshing = False
        self._disposed = False
        self._installing_agent = False

        self.setWindowTitle("OurDevices")
        self.setMinimumSize(900, 640)
        self.resize(1180, 780)
        self.setStyleSheet(load_stylesheet("dashboard.qss"))

        root = QVBoxLayout(self)
        root.setContentsMargins(24, 20, 24, 20)
        root.setSpacing(16)
        root.addWidget(self._build_header())
        root.addWidget(self._build_link_banner())
        root.addWidget(self._build_update_banner())
        self.pages = QStackedWidget()
        self.pages.addWidget(self._build_home_page())
        self.pages.addWidget(self._build_settings_page())
        root.addWidget(self.pages, 1)

        runtime.heartbeat_sent.connect(self._on_heartbeat)
        runtime.state_changed.connect(self._on_agent_state)
        runtime.location_status.connect(self._on_location_status)
        self._on_agent_state(runtime.state, runtime.state_detail)
        self._render_this_device()

        self.refresh_timer = QTimer(self)
        self.refresh_timer.timeout.connect(self._auto_refresh)
        self.refresh_timer.start(DEVICE_LIST_REFRESH_MS)
        # Mantiene al día los «hace X min» sin pedir nada al servidor.
        self.clock_timer = QTimer(self)
        self.clock_timer.timeout.connect(self._refresh_relative_times)
        self.clock_timer.start(RELATIVE_TIME_REFRESH_MS)
        if self.updates:
            self.updates.state_changed.connect(self._on_update_state)
            self._on_update_state(self.updates.state, self.updates.detail)
        self.refresh_devices()

    # ==== Construcción =====================================================================

    def _build_header(self) -> QWidget:
        header = QFrame()
        header.setObjectName("header")
        layout = QHBoxLayout(header)
        layout.setContentsMargins(18, 12, 14, 12)
        layout.setSpacing(12)

        logo = QLabel()
        logo.setPixmap(brand_pixmap(36))
        layout.addWidget(logo)
        brand = QVBoxLayout()
        brand.setSpacing(0)
        brand.addWidget(_label("OurDevices", "brandTitle"))
        brand.addWidget(_label("Monitor de dispositivos", "brandCaption"))
        layout.addLayout(brand)
        layout.addStretch(1)

        web_button = QPushButton("Abrir panel web")
        web_button.setObjectName("secondaryButton")
        web_button.setCursor(Qt.CursorShape.PointingHandCursor)
        web_button.clicked.connect(lambda: self._open_web("/dashboard"))
        layout.addWidget(web_button)

        self.settings_button = QPushButton("Configuración")
        self.settings_button.setObjectName("secondaryButton")
        self.settings_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.settings_button.clicked.connect(self.show_settings)
        layout.addWidget(self.settings_button)

        full_name = " ".join(p for p in (self.user.get("firstName"), self.user.get("lastName")) if p)
        account = QToolButton()
        account.setObjectName("accountButton")
        account.setText(f"{full_name or self.user.get('username', 'Mi cuenta')}  ▾")
        account.setToolTip(self.user.get("email", ""))
        account.setPopupMode(QToolButton.ToolButtonPopupMode.InstantPopup)
        account.setCursor(Qt.CursorShape.PointingHandCursor)
        menu = QMenu(account)
        identity = menu.addAction(self.user.get("email") or f"@{self.user.get('username', '')}")
        identity.setEnabled(False)
        menu.addAction("Mi cuenta en la web", lambda: self._open_web("/account"))
        menu.addSeparator()
        menu.addAction("Cerrar sesión", self.handle_logout)
        account.setMenu(menu)
        layout.addWidget(account)
        return header

    def _build_link_banner(self) -> QWidget:
        self.link_banner = QFrame()
        self.link_banner.setObjectName("banner")
        layout = QHBoxLayout(self.link_banner)
        layout.setContentsMargins(16, 10, 12, 10)
        self.link_banner_text = _label("", "bannerText", wrap=True)
        self.link_banner_button = QPushButton("Vincular este equipo")
        self.link_banner_button.setObjectName("secondaryButton")
        self.link_banner_button.clicked.connect(self.on_link_requested)
        layout.addWidget(self.link_banner_text, 1)
        layout.addWidget(self.link_banner_button)
        self.link_banner.hide()
        return self.link_banner

    def _build_update_banner(self) -> QWidget:
        """Aviso de que hay una versión nueva descargada, con el botón para instalarla."""
        self.update_banner = QFrame()
        self.update_banner.setObjectName("banner")
        layout = QHBoxLayout(self.update_banner)
        layout.setContentsMargins(16, 10, 12, 10)
        self.update_banner_text = _label("", "bannerText", wrap=True)
        button = QPushButton("Reiniciar y actualizar")
        button.setObjectName("primaryButton")
        button.clicked.connect(self._install_update)
        layout.addWidget(self.update_banner_text, 1)
        layout.addWidget(button)
        self.update_banner.hide()
        return self.update_banner

    def _build_home_page(self) -> QWidget:
        page = QWidget()
        layout = QHBoxLayout(page)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(16)
        layout.addWidget(self._build_this_device_card(), 7)
        layout.addWidget(self._build_other_devices_panel(), 5)
        return page

    def _build_this_device_card(self) -> QWidget:
        card = QFrame()
        card.setObjectName("card")
        outer = QVBoxLayout(card)
        outer.setContentsMargins(0, 0, 0, 0)

        scroll = QScrollArea()
        scroll.setObjectName("plainScroll")
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        body = QWidget()
        body.setObjectName("cardBody")
        layout = QVBoxLayout(body)
        layout.setContentsMargins(24, 20, 24, 20)
        layout.setSpacing(14)
        scroll.setWidget(body)
        outer.addWidget(scroll)

        layout.addWidget(_label("ESTE EQUIPO", "eyebrow"))

        title_row = QHBoxLayout()
        title_box = QVBoxLayout()
        title_box.setSpacing(2)
        # Con ajuste de línea: un nombre largo (p. ej. andresyate-ASUS-EXPERTBOOK-B1403CVA) parte en los
        # guiones en vez de ensanchar el panel, sacar de la vista el estado y mostrar una barra horizontal.
        self.this_name = _label(socket.gethostname(), "heroTitle", wrap=True)
        self.this_subtitle = _label("", "mutedText")
        title_box.addWidget(self.this_name)
        title_box.addWidget(self.this_subtitle)
        title_row.addLayout(title_box, 1)
        self.status_pill = _label("", "statusPill")
        title_row.addWidget(self.status_pill, 0, Qt.AlignmentFlag.AlignTop)
        layout.addLayout(title_row)

        # Estado del envío en una línea clara, con la acción de pausar al lado.
        status_box = QFrame()
        status_box.setObjectName("statusBox")
        status_layout = QHBoxLayout(status_box)
        status_layout.setContentsMargins(14, 12, 12, 12)
        status_text = QVBoxLayout()
        status_text.setSpacing(2)
        self.status_detail = _label("", "statusDetail", wrap=True)
        self.last_sent = _label("", "mutedText")
        status_text.addWidget(self.status_detail)
        status_text.addWidget(self.last_sent)
        status_layout.addLayout(status_text, 1)
        self.pause_button = QPushButton("Pausar envío")
        self.pause_button.setObjectName("secondaryButton")
        self.pause_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.pause_button.clicked.connect(lambda: self.on_toggle_pause(self.runtime.state != "paused"))
        status_layout.addWidget(self.pause_button)
        layout.addWidget(status_box)

        # Qué se comparte, con acceso directo a cambiarlo.
        sharing_row = QHBoxLayout()
        sharing_row.setSpacing(8)
        sharing_row.addWidget(_label("Compartes:", "mutedText"))
        self.location_chip = _label("", "chip")
        self.wifi_chip = _label("", "chip")
        sharing_row.addWidget(self.location_chip)
        sharing_row.addWidget(self.wifi_chip)
        sharing_row.addStretch(1)
        change = QPushButton("Cambiar")
        change.setObjectName("linkButton")
        change.setCursor(Qt.CursorShape.PointingHandCursor)
        change.clicked.connect(self.show_settings)
        sharing_row.addWidget(change)
        layout.addLayout(sharing_row)

        metrics = QGridLayout()
        metrics.setSpacing(10)
        self.cpu_tile = MetricTile("Procesador")
        self.memory_tile = MetricTile("Memoria")
        self.storage_tile = MetricTile("Disco")
        self.battery_tile = MetricTile("Batería")
        for index, tile in enumerate((self.cpu_tile, self.memory_tile, self.storage_tile, self.battery_tile)):
            metrics.addWidget(tile, 0, index)
        layout.addLayout(metrics)

        # Detalles como pares etiqueta/valor (antes era un bloque de HTML).
        layout.addWidget(_label("DETALLES", "eyebrow"))
        details = QFrame()
        details.setObjectName("detailsGrid")
        grid = QGridLayout(details)
        grid.setContentsMargins(16, 12, 16, 12)
        grid.setHorizontalSpacing(24)
        grid.setVerticalSpacing(10)
        grid.setColumnStretch(1, 1)
        grid.setColumnStretch(3, 1)
        self.detail_values: dict[str, QLabel] = {}
        fields = [
            ("os", "Sistema"), ("ip", "Dirección IP"),
            ("network", "Red"), ("location", "Ubicación"),
            ("cpu_model", "Procesador"), ("gpu", "Gráficos"),
            ("ram", "Memoria total"), ("screen", "Pantalla"),
        ]
        for index, (key, title) in enumerate(fields):
            row, column = divmod(index, 2)
            grid.addWidget(_label(title, "detailLabel"), row, column * 2, Qt.AlignmentFlag.AlignTop)
            value = _label("—", "detailValue", wrap=True)
            value.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
            self.detail_values[key] = value
            grid.addWidget(value, row, column * 2 + 1, Qt.AlignmentFlag.AlignTop)
        layout.addWidget(details)

        actions = QHBoxLayout()
        self.view_web_button = QPushButton("Ver este equipo en la web")
        self.view_web_button.setObjectName("primaryButton")
        self.view_web_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.view_web_button.clicked.connect(self._open_this_device_in_web)
        actions.addWidget(self.view_web_button)
        actions.addStretch(1)
        layout.addLayout(actions)
        layout.addStretch(1)
        return card

    def _build_other_devices_panel(self) -> QWidget:
        panel = QFrame()
        panel.setObjectName("card")
        layout = QVBoxLayout(panel)
        layout.setContentsMargins(20, 20, 20, 16)
        layout.setSpacing(10)

        heading = QHBoxLayout()
        heading.addWidget(_label("Mis otros dispositivos", "panelTitle"))
        heading.addStretch(1)
        self.list_count = _label("", "mutedText")
        heading.addWidget(self.list_count)
        layout.addLayout(heading)

        self.summary = _label("", "mutedText")
        layout.addWidget(self.summary)

        self.search_input = QLineEdit()
        self.search_input.setObjectName("searchInput")
        self.search_input.setPlaceholderText("Buscar por nombre, tipo o estado…")
        self.search_input.setClearButtonEnabled(True)
        self.search_input.textChanged.connect(self._render_device_list)
        layout.addWidget(self.search_input)

        self.list = QListWidget()
        self.list.setObjectName("deviceList")
        self.list.setSelectionMode(QListWidget.SelectionMode.NoSelection)
        self.list.setVerticalScrollMode(QListWidget.ScrollMode.ScrollPerPixel)
        layout.addWidget(self.list, 1)

        footer = QHBoxLayout()
        self.list_status = _label("", "footnote")
        footer.addWidget(self.list_status, 1)
        self.refresh_button = QPushButton("Actualizar")
        self.refresh_button.setObjectName("linkButton")
        self.refresh_button.setCursor(Qt.CursorShape.PointingHandCursor)
        self.refresh_button.clicked.connect(self.refresh_devices)
        footer.addWidget(self.refresh_button)
        layout.addLayout(footer)
        return panel

    def _settings_group(self, title: str, description: str = "") -> tuple[QFrame, QVBoxLayout]:
        group = QFrame()
        group.setObjectName("card")
        layout = QVBoxLayout(group)
        layout.setContentsMargins(22, 18, 22, 18)
        layout.setSpacing(8)
        layout.addWidget(_label(title, "panelTitle"))
        if description:
            layout.addWidget(_label(description, "mutedText", wrap=True))
        return group, layout

    @staticmethod
    def _option(layout: QVBoxLayout, text: str, checked: bool, enabled: bool, on_toggle):
        checkbox = QCheckBox(text)
        checkbox.setChecked(checked)
        checkbox.setEnabled(enabled)
        checkbox.toggled.connect(on_toggle)
        hint = _label("", "optionHint", wrap=True)
        layout.addSpacing(6)
        layout.addWidget(checkbox)
        layout.addWidget(hint)
        return checkbox, hint

    def _build_settings_page(self) -> QWidget:
        scroll = QScrollArea()
        scroll.setObjectName("plainScroll")
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        page = QWidget()
        page.setObjectName("settingsPage")
        layout = QVBoxLayout(page)
        layout.setContentsMargins(0, 0, 8, 0)
        layout.setSpacing(14)
        scroll.setWidget(page)

        top = QHBoxLayout()
        back = QPushButton("← Volver")
        back.setObjectName("linkButton")
        back.setCursor(Qt.CursorShape.PointingHandCursor)
        back.clicked.connect(self.show_home)
        top.addWidget(back)
        top.addStretch(1)
        layout.addLayout(top)
        layout.addWidget(_label("Configuración", "heroTitle"))

        windows = platform.system() == "Windows"

        privacy, privacy_layout = self._settings_group(
            "Privacidad",
            "Elige qué comparte este equipo con tu cuenta. Siempre se envían el estado de "
            "conexión y las métricas de uso (procesador, memoria, disco y batería).",
        )
        self.location_checkbox, self.location_status = self._option(
            privacy_layout, "Compartir la ubicación de este equipo",
            windows and self.preferences.location_sharing, windows, self.set_location_sharing,
        )
        self.wifi_checkbox, self.wifi_status = self._option(
            privacy_layout, "Compartir el nombre de la red Wi-Fi",
            windows and self.preferences.wifi_ssid_sharing, windows, self.set_wifi_ssid_sharing,
        )
        if windows:
            self.location_status.setText(
                "Se actualiza en cada reporte." if self.preferences.location_sharing else "No se comparte."
            )
            self.wifi_status.setText(
                "Se envía solo el nombre de la red, nunca su contraseña."
                if self.preferences.wifi_ssid_sharing else "No se comparte."
            )
        else:
            self.location_status.setText("Disponible solo en Windows.")
            self.wifi_status.setText("Disponible solo en Windows.")
        self.remote_checkbox, self.remote_status = self._option(
            privacy_layout, "Permitir el acceso remoto",
            self.preferences.remote_access, True, self.set_remote_access,
        )
        self.remote_status.setTextFormat(Qt.TextFormat.RichText)  # enlace al servidor de acceso remoto
        self.remote_status.setOpenExternalLinks(True)
        self._refresh_remote_status()
        layout.addWidget(privacy)

        behavior, behavior_layout = self._settings_group(
            "Comportamiento", "Cómo funciona OurDevices en este equipo."
        )
        autostart_supported = autostart.is_supported()
        self.autostart_checkbox, autostart_hint = self._option(
            behavior_layout, "Iniciar OurDevices al encender el equipo",
            autostart_supported and autostart.is_enabled(), autostart_supported, self.set_autostart,
        )
        autostart_hint.setText(
            "Arranca en la bandeja del sistema, sin abrir la ventana."
            if autostart_supported else "No disponible en este sistema."
        )
        self.background_checkbox, background_hint = self._option(
            behavior_layout, "Al cerrar la ventana, seguir en la bandeja del sistema",
            self.preferences.run_in_background, self._tray_available,
            lambda value: setattr(self.preferences, "run_in_background", value),
        )
        background_hint.setText(
            "Si lo desactivas, cerrar la ventana detiene el envío del estado."
            if self._tray_available else "La bandeja del sistema no está disponible en este escritorio."
        )
        layout.addWidget(behavior)

        if self._on_change_server:
            advanced, advanced_layout = self._settings_group(
                "Avanzado",
                "Servidor al que envía su estado este equipo. Cambiarlo cierra la sesión y "
                "desvincula el equipo de la cuenta actual.",
            )
            server_row = QHBoxLayout()
            server_row.addWidget(_label(self.server_label or "—", "detailValue"), 1)
            change_server = QPushButton("Cambiar servidor…")
            change_server.setObjectName("secondaryButton")
            change_server.clicked.connect(lambda: self._on_change_server(self))
            server_row.addWidget(change_server)
            advanced_layout.addSpacing(6)
            advanced_layout.addLayout(server_row)
            layout.addWidget(advanced)

        if self.updates:
            updates, updates_layout = self._settings_group(
                "Actualizaciones",
                f"Versión instalada: {APP_VERSION}. OurDevices busca versiones nuevas al iniciar y cada 6 horas "
                "en tu servidor.",
            )
            self.update_status = _label("", "optionHint", wrap=True)
            updates_layout.addSpacing(4)
            updates_layout.addWidget(self.update_status)
            update_row = QHBoxLayout()
            self.update_check_button = QPushButton("Buscar actualizaciones")
            self.update_check_button.setObjectName("secondaryButton")
            self.update_check_button.clicked.connect(lambda: self.updates.check(manual=True))
            self.update_install_button = QPushButton("Reiniciar y actualizar")
            self.update_install_button.setObjectName("primaryButton")
            self.update_install_button.clicked.connect(self._install_update)
            self.update_install_button.hide()
            update_row.addWidget(self.update_check_button)
            update_row.addWidget(self.update_install_button)
            update_row.addStretch(1)
            updates_layout.addSpacing(4)
            updates_layout.addLayout(update_row)
            self.auto_update_checkbox, auto_update_hint = self._option(
                updates_layout, "Instalar las actualizaciones automáticamente",
                self.preferences.auto_update, True,
                lambda value: setattr(self.preferences, "auto_update", value),
            )
            auto_update_hint.setText(
                "Se instalan con la ventana cerrada: OurDevices se reinicia solo en unos segundos y sigue "
                "en la bandeja. Con la ventana abierta, te avisa primero."
            )
            layout.addWidget(updates)

        about, about_layout = self._settings_group("Acerca de")
        about_grid = QGridLayout()
        about_grid.setHorizontalSpacing(24)
        about_grid.setVerticalSpacing(6)
        for row, (title, value) in enumerate((
            ("Versión", APP_VERSION),
            ("Servidor", self.server_label or "—"),
            ("Cuenta", self.user.get("email") or self.user.get("username") or "—"),
        )):
            about_grid.addWidget(_label(title, "detailLabel"), row, 0)
            about_grid.addWidget(_label(value, "detailValue"), row, 1)
        about_grid.setColumnStretch(1, 1)
        about_layout.addSpacing(4)
        about_layout.addLayout(about_grid)
        logs_row = QHBoxLayout()
        logs_button = QPushButton("Abrir carpeta de registros")
        logs_button.setObjectName("secondaryButton")
        logs_button.setToolTip("Útil si necesitas reportar un problema.")
        logs_button.clicked.connect(lambda: QDesktopServices.openUrl(QUrl.fromLocalFile(str(logs_dir()))))
        logs_row.addWidget(logs_button)
        logs_row.addStretch(1)
        about_layout.addSpacing(6)
        about_layout.addLayout(logs_row)
        layout.addWidget(about)
        layout.addStretch(1)
        return scroll

    # ==== Navegación =======================================================================

    def show_settings(self):
        self.pages.setCurrentIndex(1)
        self.settings_button.setEnabled(False)

    def show_home(self):
        self.pages.setCurrentIndex(0)
        self.settings_button.setEnabled(True)

    def _open_web(self, path: str):
        if not QDesktopServices.openUrl(QUrl(f"{self.web_url}{path}")):
            QMessageBox.warning(
                self,
                "No se pudo abrir el navegador",
                "Revisa que tengas un navegador predeterminado configurado.",
            )

    def _open_this_device_in_web(self):
        if self.device_id:
            self._open_web(f"/dashboard/devices/{self.device_id}/location")

    def _open_device_in_web(self, device: dict):
        self._open_web(f"/dashboard/devices/{device.get('id')}/location")

    # ==== Este equipo ======================================================================

    def _on_agent_state(self, state: str, detail: str):
        text, default_detail, tone = AGENT_STATES.get(state, AGENT_STATES["stopped"])
        self.status_pill.setText(f"●  {text}")
        self.status_pill.setProperty("tone", tone)
        _repolish(self.status_pill)
        self.status_detail.setText(detail if state in ("error", "unlinked") and detail else default_detail)
        self.pause_button.setText("Reanudar envío" if state == "paused" else "Pausar envío")
        self.pause_button.setVisible(state not in ("unlinked", "stopped"))
        if state == "syncing":
            self.link_banner.hide()
        self._refresh_relative_times()

    def _on_heartbeat(self, device: dict):
        if device.get("id"):
            self.device_id = device["id"]
            self.this_device = device
            for index, entry in enumerate(self.devices):
                if entry.get("id") == device["id"]:
                    self.devices[index] = device
        self._render_this_device()

    def _on_location_status(self, message: str):
        if self.preferences.location_sharing:
            self.location_status.setText(message)

    def _render_this_device(self):
        device = self.this_device or {}
        telemetry = device.get("telemetry") or {}
        if device:
            self.this_name.setText(_device_name(device))
            os_label = " ".join(p for p in (device.get("osName"), device.get("osVersion")) if p)
            self.this_subtitle.setText(" · ".join(p for p in (device.get("deviceTypeName"), os_label) if p))
        else:
            self.this_subtitle.setText("Esperando el primer reporte…")

        sharing_location = self.preferences.location_sharing
        sharing_wifi = self.preferences.wifi_ssid_sharing
        self.location_chip.setText("Ubicación: sí" if sharing_location else "Ubicación: no")
        self.location_chip.setProperty("active", sharing_location)
        self.wifi_chip.setText("Wi-Fi: sí" if sharing_wifi else "Wi-Fi: no")
        self.wifi_chip.setProperty("active", sharing_wifi)
        _repolish(self.location_chip)
        _repolish(self.wifi_chip)

        cpu, memory = telemetry.get("cpuUsagePercent"), telemetry.get("memoryUsagePercent")
        self.cpu_tile.set_value(format_percent(cpu), cpu, warn_above=90)
        self.memory_tile.set_value(format_percent(memory), memory, warn_above=90)
        free, total = telemetry.get("freeStorageMB"), telemetry.get("totalStorageMB")
        if free is not None and total:
            used = 100 * (1 - free / total)
            self.storage_tile.set_value(f"{format_gb(free)} libres", used, f"de {format_gb(total)}", warn_above=90)
        else:
            self.storage_tile.set_value(None)
        battery = telemetry.get("batteryLevel", device.get("batteryLevel"))
        # Los equipos de escritorio no tienen batería: mejor no mostrar «Sin datos».
        self.battery_tile.setVisible(battery is not None)
        if battery is not None:
            self.battery_tile.set_value(
                format_percent(battery), battery, _battery_caption(telemetry)
            )

        specs = self.this_specs or {}
        network = NETWORK_LABELS.get(telemetry.get("networkType"), telemetry.get("networkType"))
        if network and telemetry.get("wifiSsid"):
            network = f"{network} · {telemetry['wifiSsid']}"
        latitude, longitude = telemetry.get("latitude"), telemetry.get("longitude")
        if latitude is not None and longitude is not None:
            location = f"{float(latitude):.4f}, {float(longitude):.4f}"
        else:
            location = "Esperando ubicación…" if sharing_location else "No se comparte"
        cpu_model = specs.get("cpuModel")
        if cpu_model and specs.get("cpuCores"):
            cpu_model = f"{cpu_model} ({specs['cpuCores']} núcleos)"
        values = {
            "os": " ".join(p for p in (device.get("osName"), device.get("osVersion")) if p),
            "ip": device.get("ipAddress"),
            "network": network or ("Desconocida (VPN o red virtual)" if telemetry else None),
            "location": location,
            "cpu_model": cpu_model,
            "gpu": specs.get("gpuModel"),
            "ram": format_gb(telemetry.get("totalMemoryMB")),
            "screen": specs.get("screenResolution"),
        }
        for key, label in self.detail_values.items():
            label.setText(values.get(key) or "—")

        self.view_web_button.setEnabled(bool(self.device_id))
        if self.device_id and self._specs_requested_for != self.device_id:
            self._load_specs(self.device_id)

    def _load_specs(self, device_id: str):
        self._specs_requested_for = device_id

        def on_loaded(specs):
            if device_id == self.device_id:
                self.this_specs = specs
                self._render_this_device()

        def on_error(error):
            if is_unauthorized(error):
                self.on_session_expired()
            else:
                logger.info("No se pudieron cargar las especificaciones: %s", error)

        run_in_background(lambda: self.specs_service.get_specs(device_id), on_loaded, on_error)

    def _refresh_relative_times(self):
        state = self.runtime.state
        if state == "paused":
            self.last_sent.setText("Reanuda el envío para que tu cuenta lo vea en línea.")
        elif self.runtime.last_success:
            self.last_sent.setText(f"Último envío: {format_relative(self.runtime.last_success)}")
        elif state in ("starting", "syncing", "error"):
            self.last_sent.setText("Aún no se ha enviado ningún reporte.")
        else:
            self.last_sent.setText("")
        if self._list_updated_at and not self._refreshing:
            self.list_status.setText(f"Actualizado {format_relative(self._list_updated_at)}")

    # ==== Mis otros dispositivos ===========================================================

    def _auto_refresh(self):
        if self.isVisible():
            self.refresh_devices()

    def refresh_devices(self):
        if self._refreshing:
            return
        self._refreshing = True
        self.refresh_button.setEnabled(False)
        self.list_status.setText("Actualizando…")
        run_in_background(self.devices_service.list_mine, self._on_devices_loaded, self._on_devices_failed)

    def _on_devices_loaded(self, devices):
        self._refreshing = False
        self.refresh_button.setEnabled(True)
        self.devices = devices
        self._list_updated_at = datetime.now()
        mine = next((d for d in devices if d.get("id") == self.device_id), None)
        if mine and not self.this_device:
            self.this_device = mine
            self._render_this_device()
        self._render_device_list()
        self._refresh_relative_times()

    def _on_devices_failed(self, error: Exception):
        self._refreshing = False
        self.refresh_button.setEnabled(True)
        if is_unauthorized(error):
            self.on_session_expired()
            return
        self.list_status.setText(f"No se pudo actualizar: {friendly_error(error)}")
        if not self.devices:
            self._show_list_message("No se pudieron cargar tus dispositivos.")

    def _show_list_message(self, text: str):
        self.list.clear()
        item = QListWidgetItem(text)
        item.setFlags(Qt.ItemFlag.NoItemFlags)
        item.setTextAlignment(Qt.AlignmentFlag.AlignCenter)
        item.setSizeHint(QSize(0, 96))
        self.list.addItem(item)

    def _render_device_list(self):
        others = [d for d in self.devices if d.get("id") != self.device_id]
        others.sort(key=lambda d: (not _is_online(d), _device_name(d).casefold()))
        query = self.search_input.text().strip().casefold()
        visible = []
        for device in others:
            status = "en línea" if _is_online(device) else "desconectado"
            haystack = f"{_device_name(device)} {device.get('deviceTypeName', '')} {device.get('osName', '')} {status}"
            if not query or query in haystack.casefold():
                visible.append(device)

        online = sum(1 for d in others if _is_online(d))
        self.summary.setText(f"{online} en línea · {len(others) - online} desconectados" if others else "")
        self.list_count.setText(f"{len(visible)} de {len(others)}" if query else "")

        self.list.clear()
        if not others:
            self._show_list_message(
                "Aún no tienes otros dispositivos.\nInstala OurDevices en otro equipo o la app en tu móvil."
            )
            return
        if not visible:
            self._show_list_message("No hay resultados para esa búsqueda.")
            return
        for device in visible:
            row = DeviceRow(device, self._open_device_in_web, self._connect_remote)
            row.ensurePolished()  # aplica la hoja de estilos antes de medir (fuentes y paddings reales)
            item = QListWidgetItem()
            item.setSizeHint(QSize(0, row.sizeHint().height() + 2))  # + el borde inferior del item
            item.setFlags(Qt.ItemFlag.ItemIsEnabled)
            self.list.addItem(item)
            self.list.setItemWidget(item, row)

    # ==== Vinculación ======================================================================

    def set_this_device(self, device_id: str):
        self.device_id = device_id
        self.link_banner.hide()
        self.refresh_devices()
        self._render_this_device()

    def show_linking(self):
        self.link_banner_text.setText("Vinculando este equipo con tu cuenta…")
        self.link_banner_button.setEnabled(False)
        self.link_banner.show()

    def show_link_error(self, message: str):
        self.link_banner_text.setText(f"No se pudo vincular este equipo. {message}")
        self.link_banner_button.setText("Reintentar")
        self.link_banner_button.setEnabled(True)
        self.link_banner.show()

    def show_unlinked(self, message: str):
        self.device_id = None
        self.this_device = None
        self.link_banner_text.setText(message)
        self.link_banner_button.setText("Vincular de nuevo")
        self.link_banner_button.setEnabled(True)
        self.link_banner.show()
        self._render_this_device()

    # ==== Configuración ====================================================================

    def set_location_sharing(self, enabled: bool):
        if enabled:
            try:
                LocationService.request_access()
            except LocationUnavailableError as error:
                self.location_checkbox.blockSignals(True)
                self.location_checkbox.setChecked(False)
                self.location_checkbox.blockSignals(False)
                self.preferences.location_sharing = False
                self.location_status.setText(str(error))
                return
            self.location_status.setText("Activada. Se enviará en el próximo reporte.")
        else:
            self.location_status.setText("Desactivada. La última posición se borrará en el próximo reporte.")
        self.preferences.location_sharing = enabled
        self.runtime.sync_now()
        self._render_this_device()

    def set_wifi_ssid_sharing(self, enabled: bool):
        self.wifi_status.setText(
            "Se envía solo el nombre de la red, nunca su contraseña."
            if enabled else "Dejará de compartirse en el próximo reporte."
        )
        self.preferences.wifi_ssid_sharing = enabled
        self.runtime.sync_now()
        self._render_this_device()

    def set_remote_access(self, enabled: bool):
        if enabled and not meshagent.is_installed(force=True):
            self._set_remote_checkbox(False)  # se marca cuando termine la instalación
            self._install_agent()
            return
        self.preferences.remote_access = enabled
        self._refresh_remote_status(force=True)
        self.runtime.sync_now()

    def _enable_remote_access(self):
        self.preferences.remote_access = True
        self._set_remote_checkbox(True)
        self._refresh_remote_status()
        self.runtime.sync_now()

    def _set_remote_checkbox(self, checked: bool):
        self.remote_checkbox.blockSignals(True)
        self.remote_checkbox.setChecked(checked)
        self.remote_checkbox.blockSignals(False)

    @staticmethod
    def _api_message(error: BaseException) -> str:
        """Como friendly_error, pero conserva la explicación del servidor también en los 5xx."""
        if isinstance(error, ApiError) and error.description:
            return error.description
        return friendly_error(error)

    def _install_agent(self) -> None:
        """Pide la dirección del agente al servidor, confirma e instala (un aviso de administrador)."""
        if self._installing_agent:
            return
        self._installing_agent = True
        self.remote_checkbox.setEnabled(False)
        self.remote_status.setText("Consultando el servidor de acceso remoto…")

        def finished():
            self._installing_agent = False
            self.remote_checkbox.setEnabled(True)

        def on_agent_info(info: dict):
            server_url = str(info.get("serverUrl") or "").rstrip("/")
            server_name = server_url.removeprefix("https://") or "tu servidor"
            if not meshagent.can_install():
                finished()
                link = (f'<a href="{server_url}">{server_name}</a>'
                        if server_url.startswith("https://") else server_name)
                self.remote_status.setText(
                    f"En este sistema el agente se instala a mano: entra a {link}, agrega este "
                    "equipo a tu grupo y vuelve a activar esta opción."
                )
                return
            answer = QMessageBox.question(
                self,
                "Activar el acceso remoto",
                "El acceso remoto usa el agente de MeshCentral de tu propio servidor "
                f"({server_name}). Con él podrás abrir el escritorio de este equipo desde el "
                "navegador, entrando con tu Cuenta bgyato.\n\n"
                "OurDevices descargará el agente e instalará su servicio. Windows te pedirá permiso "
                "de administrador una vez.\n\n¿Continuar?",
            )
            if answer != QMessageBox.StandardButton.Yes:
                finished()
                self._refresh_remote_status()
                return
            self.remote_status.setText("Descargando e instalando el agente… puede tardar un minuto.")
            run_in_background(lambda: meshagent.install(info["downloadUrl"]),
                              on_success=on_installed, on_error=on_install_error)

        def on_installed(result):
            finished()
            if result is None:
                self.remote_status.setText(
                    "Se canceló el permiso de administrador; el agente no se instaló."
                )
                return
            self._enable_remote_access()

        def on_install_error(error):
            finished()
            logger.warning("No se pudo instalar el agente de acceso remoto: %s", error)
            self.remote_status.setText(
                str(error) if isinstance(error, meshagent.MeshAgentError)
                else "No se pudo instalar el agente de acceso remoto."
            )

        def on_info_error(error):
            finished()
            if is_unauthorized(error):
                self.on_session_expired()
                return
            logger.warning("No se pudo consultar el acceso remoto: %s", error)
            self.remote_status.setText(self._api_message(error))

        run_in_background(self.devices_service.remote_agent,
                          on_success=on_agent_info, on_error=on_info_error)

    def _connect_remote(self, device: dict):
        """Abre en el navegador la sesión remota del equipo en MeshCentral."""
        device_id = device.get("id")
        if not device_id:
            return

        def on_success(response: dict):
            url = str(response.get("url") or "")
            if url.startswith(("https://", "http://")):
                QDesktopServices.openUrl(QUrl(url))
            else:
                QMessageBox.warning(self, "Acceso remoto", response.get("description")
                                    or "El servidor no devolvió la dirección del equipo.")

        def on_error(error):
            if is_unauthorized(error):
                self.on_session_expired()
                return
            logger.warning("No se pudo abrir el acceso remoto: %s", error)
            QMessageBox.warning(self, "Acceso remoto", self._api_message(error))

        run_in_background(lambda: self.devices_service.remote_session(str(device_id)),
                          on_success=on_success, on_error=on_error)

    def _refresh_remote_status(self, force: bool = False):
        """Muestra si el agente está instalado. Se consulta en segundo plano (tarda)."""
        if self._installing_agent:
            return
        self.remote_status.setText("Buscando el agente de acceso remoto…")

        def show(installed: bool):
            if self._installing_agent:
                return
            if not installed:
                text = ("No instalado. Al activarlo, OurDevices instalará el agente por ti."
                        if meshagent.can_install()
                        else "No instalado. En este sistema el agente se instala a mano.")
            elif self.preferences.remote_access:
                text = ("Agente de acceso remoto instalado: tus otros equipos y la web mostrarán "
                        "«Conectar» para este.")
            else:
                text = "Agente de acceso remoto instalado. No se comparte con tu cuenta."
            self.remote_status.setText(text)

        run_in_background(lambda: meshagent.is_installed(force=force), on_success=show,
                          on_error=lambda _error: show(False))

    def set_autostart(self, enabled: bool):
        try:
            autostart.set_enabled(enabled)
        except OSError as error:
            logger.warning("No se pudo cambiar el inicio automático: %s", error)
            self.autostart_checkbox.blockSignals(True)
            self.autostart_checkbox.setChecked(not enabled)
            self.autostart_checkbox.blockSignals(False)
            QMessageBox.warning(self, "Inicio automático", "No se pudo cambiar esta opción en el sistema.")

    # ==== Sesión y ciclo de vida ===========================================================

    def handle_logout(self):
        answer = QMessageBox.question(
            self,
            "Cerrar sesión",
            "Al cerrar sesión, este equipo dejará de enviar su estado hasta que vuelvas a "
            "iniciar sesión.\n\n¿Quieres continuar?",
            QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
            QMessageBox.StandardButton.Cancel,
        )
        if answer == QMessageBox.StandardButton.Yes:
            self.on_logout()

    def _on_update_state(self, state: str, detail: str) -> None:
        if self._disposed:
            return
        ready = state == "ready"
        version = self.updates.available.version if self.updates and self.updates.available else ""
        self.update_banner_text.setText(f"Hay una versión nueva de OurDevices ({version}) lista para instalarse.")
        self.update_banner.setVisible(ready)
        if hasattr(self, "update_status"):
            self.update_status.setText(detail or "Aún no se ha buscado.")
            self.update_install_button.setVisible(ready)
            self.update_check_button.setEnabled(state not in ("checking", "downloading", "installing"))

    def _install_update(self) -> None:
        if self.updates:
            self.updates.install(background=False)

    def dispose(self):
        """Cierra la ventana definitivamente (al cerrar sesión o salir)."""
        self._disposed = True
        if self.updates:
            try:
                self.updates.state_changed.disconnect(self._on_update_state)
            except TypeError:
                pass
        self.refresh_timer.stop()
        self.clock_timer.stop()
        for signal, slot in (
            (self.runtime.heartbeat_sent, self._on_heartbeat),
            (self.runtime.state_changed, self._on_agent_state),
            (self.runtime.location_status, self._on_location_status),
        ):
            try:
                signal.disconnect(slot)
            except TypeError:
                pass
        self.close()
        self.deleteLater()

    def closeEvent(self, event):
        if self._disposed:
            event.accept()
            return
        if self.on_close():
            self.hide()
            event.ignore()
            return
        event.accept()
