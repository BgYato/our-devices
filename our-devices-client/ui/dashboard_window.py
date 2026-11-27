import html
import logging
import platform
from datetime import datetime
from urllib.parse import urlencode

from PyQt6.QtCore import Qt, QTimer, QUrl
from PyQt6.QtGui import QDesktopServices
from PyQt6.QtWidgets import (
    QCheckBox,
    QFrame,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QListWidget,
    QListWidgetItem,
    QMessageBox,
    QProgressBar,
    QPushButton,
    QStackedWidget,
    QVBoxLayout,
    QWidget,
)

from services.api import friendly_error, is_unauthorized
from services.location import LocationService, LocationUnavailableError
from ui.style import load_stylesheet
from ui.tasks import run_in_background
from utils.paths import logs_dir

logger = logging.getLogger(__name__)

DEVICE_LIST_REFRESH_MS = 60_000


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
    ):
        super().__init__()
        self.user = user
        self.devices_service = devices_service
        self.specs_service = specs_service
        self.runtime = runtime
        self.preferences = preferences
        self.web_url = web_url.rstrip("/")
        self._tray_available = tray_available
        self.on_logout = on_logout
        self.on_session_expired = on_session_expired
        self.on_link_requested = on_link_requested
        self.on_close = on_close
        self.device_id = runtime.device_id
        self.devices: list[dict] = []
        self.selected_device_id: str | None = None
        self._refreshing = False
        self._disposed = False
        self.specs_cache: dict[str, dict | None] = {}
        self.specs_loading: set[str] = set()
        self.specs_errors: dict[str, str] = {}

        self.setWindowTitle("OurDevices · Centro de control")
        self.setMinimumSize(820, 600)
        self.resize(1180, 760)
        self.setStyleSheet(load_stylesheet("dashboard.qss"))

        self._build_ui()

        runtime.heartbeat_sent.connect(self.apply_heartbeat)
        runtime.state_changed.connect(self._on_agent_state)
        runtime.location_status.connect(self.location_status.setText)
        self._on_agent_state(runtime.state, runtime.state_detail)

        # La lista de los demás equipos se refresca sola; este equipo llega por el agente.
        self.refresh_timer = QTimer(self)
        self.refresh_timer.timeout.connect(self._auto_refresh)
        self.refresh_timer.start(DEVICE_LIST_REFRESH_MS)
        self.refresh_devices()

    def _build_ui(self):
        root = QVBoxLayout(self)
        root.setContentsMargins(26, 22, 26, 24)
        root.setSpacing(18)

        header = QFrame()
        header.setObjectName("headerCard")
        header_layout = QHBoxLayout(header)
        header_layout.setContentsMargins(22, 18, 22, 18)

        initials = "".join(
            name[:1]
            for name in (self.user.get("firstName", ""), self.user.get("lastName", ""))
            if name
        ).upper() or "U"
        avatar = QLabel(initials)
        avatar.setObjectName("avatar")
        avatar.setAlignment(Qt.AlignmentFlag.AlignCenter)
        avatar.setFixedSize(46, 46)

        name = " ".join(
            part for part in (self.user.get("firstName"), self.user.get("lastName")) if part
        ) or self.user.get("username", "Usuario")
        greeting = QLabel(f"Hola, {name}")
        greeting.setObjectName("greeting")
        greeting.setTextFormat(Qt.TextFormat.PlainText)
        account = QLabel(f"@{self.user.get('username', '')}  ·  Centro de control")
        account.setObjectName("mutedText")
        account.setTextFormat(Qt.TextFormat.PlainText)

        identity = QVBoxLayout()
        identity.setSpacing(3)
        identity.addWidget(greeting)
        identity.addWidget(account)

        self.connection_badge = QLabel("Conectando")
        self.connection_badge.setObjectName("connectionBadge")
        self.connection_badge.setAlignment(Qt.AlignmentFlag.AlignCenter)

        self.refresh_button = QPushButton("↻  Actualizar")
        self.refresh_button.setObjectName("secondaryButton")
        self.refresh_button.clicked.connect(self.refresh_devices)

        self.settings_button = QPushButton("Configuración")
        self.settings_button.setObjectName("secondaryButton")
        self.settings_button.clicked.connect(self.show_settings)

        logout_button = QPushButton("Cerrar sesión")
        logout_button.setObjectName("logoutButton")
        logout_button.clicked.connect(self.handle_logout)

        header_layout.addWidget(avatar)
        header_layout.addLayout(identity)
        header_layout.addStretch(1)
        header_layout.addWidget(self.connection_badge)
        header_layout.addWidget(self.refresh_button)
        header_layout.addWidget(self.settings_button)
        header_layout.addWidget(logout_button)
        root.addWidget(header)

        self.link_banner = QFrame()
        self.link_banner.setObjectName("linkBanner")
        banner_layout = QHBoxLayout(self.link_banner)
        banner_layout.setContentsMargins(16, 10, 12, 10)
        self.link_banner_text = QLabel()
        self.link_banner_text.setObjectName("linkBannerText")
        self.link_banner_text.setWordWrap(True)
        self.link_banner_button = QPushButton("Vincular este equipo")
        self.link_banner_button.setObjectName("secondaryButton")
        self.link_banner_button.clicked.connect(self.on_link_requested)
        banner_layout.addWidget(self.link_banner_text, 1)
        banner_layout.addWidget(self.link_banner_button)
        self.link_banner.hide()
        root.addWidget(self.link_banner)

        self.pages = QStackedWidget()
        root.addWidget(self.pages, 1)
        dashboard_page = QWidget()
        dashboard_layout = QVBoxLayout(dashboard_page)
        dashboard_layout.setContentsMargins(0, 0, 0, 0)
        dashboard_layout.setSpacing(18)

        overview = QHBoxLayout()
        overview.setSpacing(12)
        self.total_count = self._summary_card("DISPOSITIVOS", "—", "registrados", "blue")
        self.online_count = self._summary_card("EN LÍNEA", "—", "conectados ahora", "green")
        self.offline_count = self._summary_card("DESCONECTADOS", "—", "sin señal reciente", "amber")
        overview.addWidget(self.total_count)
        overview.addWidget(self.online_count)
        overview.addWidget(self.offline_count)
        dashboard_layout.addLayout(overview)

        workspace = QHBoxLayout()
        workspace.setSpacing(16)

        list_panel = QFrame()
        list_panel.setObjectName("panel")
        list_layout = QVBoxLayout(list_panel)
        list_layout.setContentsMargins(18, 18, 18, 18)
        list_layout.setSpacing(12)

        list_heading = QHBoxLayout()
        title = QLabel("Mis dispositivos")
        title.setObjectName("panelTitle")
        self.list_count = QLabel("Cargando…")
        self.list_count.setObjectName("mutedText")
        list_heading.addWidget(title)
        list_heading.addStretch(1)
        list_heading.addWidget(self.list_count)
        list_layout.addLayout(list_heading)

        self.search_input = QLineEdit()
        self.search_input.setObjectName("searchInput")
        self.search_input.setPlaceholderText("Buscar por nombre, sistema o estado…")
        self.search_input.textChanged.connect(self._render_device_list)
        list_layout.addWidget(self.search_input)

        self.list = QListWidget()
        self.list.setObjectName("deviceList")
        self.list.itemClicked.connect(self.show_device_details)
        list_layout.addWidget(self.list, 1)

        list_hint = QLabel("Selecciona un equipo para consultar sus métricas y detalles.")
        list_hint.setObjectName("mutedText")
        list_hint.setWordWrap(True)
        list_layout.addWidget(list_hint)

        detail_panel = QFrame()
        detail_panel.setObjectName("panel")
        detail_layout = QVBoxLayout(detail_panel)
        detail_layout.setContentsMargins(20, 18, 20, 18)
        detail_layout.setSpacing(12)

        self.details_title = QLabel("Resumen del equipo")
        self.details_title.setObjectName("panelTitle")
        self.details_title.setTextFormat(Qt.TextFormat.PlainText)
        self.details_subtitle = QLabel("Selecciona un dispositivo de la lista")
        self.details_subtitle.setObjectName("mutedText")
        self.details_subtitle.setTextFormat(Qt.TextFormat.PlainText)
        self.details_subtitle.setWordWrap(True)
        detail_layout.addWidget(self.details_title)
        detail_layout.addWidget(self.details_subtitle)

        self.details_card = QLabel("La información del dispositivo aparecerá aquí.")
        self.details_card.setObjectName("detailsCard")
        self.details_card.setTextFormat(Qt.TextFormat.RichText)
        self.details_card.setWordWrap(True)
        self.details_card.setAlignment(Qt.AlignmentFlag.AlignTop)
        detail_layout.addWidget(self.details_card, 1)

        metrics_heading = QLabel("Uso actual")
        metrics_heading.setObjectName("sectionLabel")
        detail_layout.addWidget(metrics_heading)
        self.metric_values: dict[str, QLabel] = {}
        self.metric_bars: dict[str, QProgressBar] = {}
        for key, label in (
            ("cpuUsagePercent", "Procesador"),
            ("memoryUsagePercent", "Memoria RAM"),
            ("batteryLevel", "Batería"),
            ("audioVolumePercent", "Volumen de audio"),
        ):
            row = QHBoxLayout()
            row.setSpacing(9)
            metric_label = QLabel(label)
            metric_label.setObjectName("metricLabel")
            metric_label.setMinimumWidth(84)
            metric_value = QLabel("Sin datos")
            metric_value.setObjectName("metricValue")
            metric_value.setMinimumWidth(62)
            metric_value.setAlignment(Qt.AlignmentFlag.AlignRight)
            progress = QProgressBar()
            progress.setObjectName("metricBar")
            progress.setRange(0, 100)
            progress.setTextVisible(False)
            progress.setFixedHeight(8)
            self.metric_values[key] = metric_value
            self.metric_bars[key] = progress
            row.addWidget(metric_label)
            row.addWidget(progress, 1)
            row.addWidget(metric_value)
            detail_layout.addLayout(row)

        self.map_button = QPushButton("Abrir última ubicación en el mapa")
        self.map_button.setObjectName("mapButton")
        self.map_button.setEnabled(False)
        self.map_button.clicked.connect(self.open_device_map)
        detail_layout.addWidget(self.map_button)

        workspace.addWidget(list_panel, 5)
        workspace.addWidget(detail_panel, 6)
        dashboard_layout.addLayout(workspace, 1)

        footer = QHBoxLayout()
        self.sync_status = QLabel("Preparando sincronización…")
        self.sync_status.setObjectName("mutedText")
        footer.addWidget(self.sync_status)
        footer.addStretch(1)
        dashboard_layout.addLayout(footer)

        self.pages.addWidget(dashboard_page)
        self.pages.addWidget(self._build_settings_page())

    def _build_settings_page(self) -> QWidget:
        page = QFrame()
        page.setObjectName("panel")
        layout = QVBoxLayout(page)
        layout.setContentsMargins(24, 22, 24, 24)
        layout.setSpacing(14)

        heading = QHBoxLayout()
        title = QLabel("Privacidad y permisos")
        title.setObjectName("panelTitle")
        back_button = QPushButton("Volver al panel")
        back_button.setObjectName("secondaryButton")
        back_button.clicked.connect(self.show_dashboard)
        heading.addWidget(title)
        heading.addStretch(1)
        heading.addWidget(back_button)
        layout.addLayout(heading)

        description = QLabel(
            "Controla qué datos de este PC se comparten. La ubicación y el nombre de red "
            "son opcionales e independientes."
        )
        description.setObjectName("mutedText")
        description.setWordWrap(True)
        layout.addWidget(description)

        self.location_checkbox = QCheckBox("Compartir ubicación de este PC")
        windows = platform.system() == "Windows"
        self.location_checkbox.setChecked(windows and self.preferences.location_sharing)
        self.location_checkbox.setToolTip(
            "La ubicación solo se obtiene y comparte cuando esta opción está activada."
        )
        self.location_checkbox.setEnabled(windows)
        self.location_checkbox.toggled.connect(self.set_location_sharing)
        layout.addWidget(self.location_checkbox)

        self.location_status = QLabel(self._initial_location_status())
        self.location_status.setObjectName("mutedText")
        self.location_status.setWordWrap(True)
        layout.addWidget(self.location_status)

        self.wifi_ssid_checkbox = QCheckBox("Compartir el nombre de la red Wi-Fi")
        self.wifi_ssid_checkbox.setChecked(windows and self.preferences.wifi_ssid_sharing)
        self.wifi_ssid_checkbox.setEnabled(windows)
        self.wifi_ssid_checkbox.setToolTip(
            "El SSID se envía junto con la telemetría. No se comparte la contraseña."
        )
        self.wifi_ssid_checkbox.toggled.connect(self.set_wifi_ssid_sharing)
        layout.addWidget(self.wifi_ssid_checkbox)

        self.wifi_ssid_status = QLabel(
            "El nombre de la red no se comparte."
            if not self.wifi_ssid_checkbox.isChecked()
            else "El nombre de la red Wi-Fi se compartirá en la próxima sincronización."
        )
        self.wifi_ssid_status.setObjectName("mutedText")
        self.wifi_ssid_status.setWordWrap(True)
        layout.addWidget(self.wifi_ssid_status)

        metrics_note = QLabel(
            "El tipo de conexión y el volumen de audio se reportan automáticamente "
            "cuando el sistema los permite."
        )
        metrics_note.setObjectName("settingsNote")
        metrics_note.setWordWrap(True)
        layout.addWidget(metrics_note)

        self.background_checkbox = QCheckBox("Al cerrar, mantener en segundo plano")
        self.background_checkbox.setObjectName("backgroundOption")
        self.background_checkbox.setChecked(self.preferences.run_in_background)
        self.background_checkbox.setEnabled(self._tray_available)
        self.background_checkbox.setToolTip(
            "La ventana se oculta en la bandeja del sistema y la sincronización continúa."
            if self._tray_available
            else "La bandeja del sistema no está disponible en este escritorio."
        )
        self.background_checkbox.toggled.connect(
            lambda value: setattr(self.preferences, "run_in_background", value)
        )
        layout.addWidget(self.background_checkbox)
        layout.addStretch(1)

        logs_button = QPushButton("Abrir carpeta de registros")
        logs_button.setObjectName("secondaryButton")
        logs_button.setToolTip("Útil si necesitas reportar un problema.")
        logs_button.clicked.connect(
            lambda: QDesktopServices.openUrl(QUrl.fromLocalFile(str(logs_dir())))
        )
        logs_row = QHBoxLayout()
        logs_row.addWidget(logs_button)
        logs_row.addStretch(1)
        layout.addLayout(logs_row)
        return page

    def show_settings(self):
        self.pages.setCurrentIndex(1)

    def show_dashboard(self):
        self.pages.setCurrentIndex(0)

    def _summary_card(self, heading: str, value: str, caption: str, accent: str) -> QFrame:
        card = QFrame()
        card.setObjectName(f"summaryCard_{accent}")
        layout = QVBoxLayout(card)
        layout.setContentsMargins(17, 14, 17, 14)
        layout.setSpacing(4)
        title = QLabel(heading)
        title.setObjectName("summaryHeading")
        number = QLabel(value)
        number.setObjectName("summaryValue")
        description = QLabel(caption)
        description.setObjectName("summaryCaption")
        layout.addWidget(title)
        layout.addWidget(number)
        layout.addWidget(description)
        card.value_label = number
        return card

    def _initial_location_status(self) -> str:
        if platform.system() != "Windows":
            return "La ubicación nativa de escritorio está disponible en Windows."
        if self.preferences.location_sharing:
            return "Ubicación activada. Esperando la primera actualización…"
        return "La ubicación no se comparte."

    @staticmethod
    def _is_online(device: dict) -> bool:
        status = device.get("status")
        return status.lower() == "online" if isinstance(status, str) else bool(device.get("isOnline"))

    def _auto_refresh(self):
        if self.isVisible():
            self.refresh_devices()

    def refresh_devices(self):
        if self._refreshing:
            return
        self._refreshing = True
        self.refresh_button.setEnabled(False)
        self.list_count.setText("Actualizando…")
        run_in_background(
            self.devices_service.list_mine, self._on_devices_loaded, self._on_devices_failed
        )

    def _on_devices_loaded(self, devices):
        self._on_refresh_finished()
        self.devices = devices
        self._render_device_list()
        self._update_summary()
        self.sync_status.setText(f"Lista actualizada a las {datetime.now():%H:%M:%S}")
        if self.selected_device_id:
            self._show_selected_details()

    def _on_devices_failed(self, error: Exception):
        self._on_refresh_finished()
        if is_unauthorized(error):
            self.on_session_expired()
            return
        self.sync_status.setText(f"No se pudo actualizar la lista: {friendly_error(error)}")
        if not self.devices:
            self.list.clear()
            self.list.addItem(QListWidgetItem("No se pudieron cargar los dispositivos."))
        self.list_count.setText("")

    def _on_refresh_finished(self):
        self._refreshing = False
        self.refresh_button.setEnabled(True)

    def _render_device_list(self):
        selected_id = self.selected_device_id
        query = self.search_input.text().strip().casefold() if hasattr(self, "search_input") else ""
        self.list.clear()
        visible_devices = []
        for device in self.devices:
            name = device.get("customName") or device.get("name") or "Sin nombre"
            os_label = " ".join(
                part for part in (device.get("osName"), device.get("osVersion")) if part
            )
            status_label = "En línea" if self._is_online(device) else "Desconectado"
            searchable = f"{name} {os_label} {device.get('deviceTypeName', '')} {status_label}".casefold()
            if query and query not in searchable:
                continue
            visible_devices.append(device)
            type_label = device.get("deviceTypeName") or "Dispositivo"
            item = QListWidgetItem(f"{name}\n{type_label}  ·  {status_label}")
            item.setData(Qt.ItemDataRole.UserRole, device.get("id"))
            item.setToolTip(f"{name}\n{os_label or 'Sistema sin datos'}\n{status_label}")
            item.setSizeHint(item.sizeHint())
            self.list.addItem(item)
            if device.get("id") == selected_id:
                self.list.setCurrentItem(item)
        self.list_count.setText(
            f"{len(visible_devices)} de {len(self.devices)}"
            if query
            else f"{len(self.devices)} equipos"
        )
        if not self.devices:
            self.list.addItem(QListWidgetItem("Aún no tienes dispositivos registrados."))
        elif query and not visible_devices:
            self.list.addItem(QListWidgetItem("No hay resultados para esa búsqueda."))

    def _update_summary(self):
        online = sum(1 for device in self.devices if self._is_online(device))
        self.total_count.value_label.setText(str(len(self.devices)))
        self.online_count.value_label.setText(str(online))
        self.offline_count.value_label.setText(str(len(self.devices) - online))

    def apply_heartbeat(self, updated_device: dict):
        self.devices = [
            updated_device if device.get("id") == updated_device.get("id") else device
            for device in self.devices
        ]
        if not any(device.get("id") == updated_device.get("id") for device in self.devices):
            self.devices.append(updated_device)
        self._render_device_list()
        self._update_summary()
        if updated_device.get("id") == self.selected_device_id:
            self._update_metric_bars(updated_device.get("telemetry") or {})
            self._render_selected_details(
                updated_device, self.specs_cache.get(self.selected_device_id)
            )

    def _update_metric_bars(self, telemetry: dict):
        for key, value_label in self.metric_values.items():
            value = telemetry.get(key)
            if value is None:
                value_label.setText("Sin datos")
                self.metric_bars[key].setValue(0)
                continue
            numeric_value = max(0, min(100, round(float(value))))
            value_label.setText(f"{numeric_value}%")
            self.metric_bars[key].setValue(numeric_value)

    def show_device_details(self, item: QListWidgetItem):
        device_id = item.data(Qt.ItemDataRole.UserRole)
        if not device_id:
            return
        self.selected_device_id = device_id
        self._show_selected_details()

    def _show_selected_details(self):
        device = next(
            (entry for entry in self.devices if entry.get("id") == self.selected_device_id),
            None,
        )
        if device is None:
            return
        device_id = device["id"]
        if device_id not in self.specs_cache and device_id not in self.specs_loading:
            self.specs_loading.add(device_id)
            self._render_selected_details(device, None)
            self._load_device_specs(device_id)
            return
        self._render_selected_details(device, self.specs_cache.get(device_id))

    def _load_device_specs(self, device_id: str):
        run_in_background(
            lambda: self.specs_service.get_specs(device_id),
            lambda specs: self._on_specs_loaded(device_id, specs),
            lambda error: self._on_specs_failed(device_id, error),
        )

    def _on_specs_loaded(self, device_id: str, specs):
        self.specs_loading.discard(device_id)
        self.specs_errors.pop(device_id, None)
        self.specs_cache[device_id] = specs
        if device_id == self.selected_device_id:
            device = next(
                (entry for entry in self.devices if entry.get("id") == device_id),
                None,
            )
            if device:
                self._render_selected_details(device, specs)

    def _on_specs_failed(self, device_id: str, error: Exception):
        self.specs_loading.discard(device_id)
        if is_unauthorized(error):
            self.on_session_expired()
            return
        self.specs_errors[device_id] = friendly_error(error)
        if device_id == self.selected_device_id:
            device = next(
                (entry for entry in self.devices if entry.get("id") == device_id),
                None,
            )
            if device:
                self._render_selected_details(device, None)

    def _render_selected_details(self, device: dict, specs: dict | None):
        telemetry = device.get("telemetry") or {}
        name = device.get("customName") or device.get("name") or "Dispositivo"
        os_label = " ".join(
            part for part in (device.get("osName"), device.get("osVersion")) if part
        ) or "Sistema sin datos"
        online = self._is_online(device)
        self.details_title.setText(name)
        self.details_subtitle.setText(
            f"{'En línea' if online else 'Desconectado'}  ·  "
            f"{device.get('deviceTypeName') or 'Dispositivo'}  ·  {os_label}"
        )
        self._update_metric_bars(telemetry)

        def safe(value, fallback="Sin datos"):
            return html.escape(str(value)) if value not in (None, "") else fallback

        storage_free = telemetry.get("freeStorageMB")
        storage_total = telemetry.get("totalStorageMB")
        storage_label = (
            f"{storage_free / 1024:.1f} GB libres de {storage_total / 1024:.1f} GB"
            if storage_free is not None and storage_total is not None
            else "Sin datos"
        )
        ram = telemetry.get("totalMemoryMB")
        ram_label = f"{ram / 1024:.1f} GB" if ram is not None else "Sin datos"
        audio_volume = telemetry.get("audioVolumePercent")
        audio_label = f"{audio_volume}%" if audio_volume is not None else "Sin datos"
        audio_muted = telemetry.get("audioMuted")
        if audio_muted is True:
            audio_label += " (silenciado)"
        network_type = telemetry.get("networkType")
        network_label = {
            "WIFI": "Wi-Fi",
            "ETHERNET": "Ethernet",
            "CELLULAR": "Celular",
        }.get(network_type, network_type or "Sin datos")
        wifi_ssid = telemetry.get("wifiSsid")
        latitude = telemetry.get("latitude")
        longitude = telemetry.get("longitude")
        has_location = latitude is not None and longitude is not None
        self.map_button.setEnabled(bool(has_location))
        location_label = (
            f"{float(latitude):.5f}, {float(longitude):.5f}"
            if has_location
            else "No compartida"
        )
        specs_block = ""
        if specs:
            specs_block = (
                "<br><span class='section'>HARDWARE</span>"
                f"<br><b>Procesador</b>　{safe(specs.get('cpuModel'))} "
                f"({safe(specs.get('cpuCores', '?'))} núcleos)"
                f"<br><b>Gráficos</b>　{safe(specs.get('gpuModel'))}"
                f"<br><b>Arquitectura</b>　{safe(specs.get('architecture'))}"
                f"<br><b>Resolución</b>　{safe(specs.get('screenResolution'))}"
            )
        elif self.selected_device_id in self.specs_loading:
            specs_block = "<br><span class='muted'>Cargando especificaciones de hardware…</span>"
        elif self.selected_device_id in self.specs_errors:
            specs_block = (
                "<br><span class='muted'>No se pudieron cargar las especificaciones.</span>"
            )
        else:
            specs_block = "<br><span class='muted'>No hay especificaciones de hardware registradas.</span>"

        self.details_card.setText(
            "<html><body>"
            "<span class='section'>ESTADO Y CONEXIÓN</span>"
            f"<br><b>Estado</b>　{'En línea' if online else 'Desconectado'}"
            f"<br><b>Última señal</b>　{safe(device.get('lastSeen'))}"
            f"<br><b>Dirección IP</b>　{safe(device.get('ipAddress'))}"
            "<br><br><span class='section'>TELEMETRÍA</span>"
            f"<br><b>Tipo de red</b>　{safe(network_label)}"
            f"<br><b>Red Wi-Fi</b>　{safe(wifi_ssid, 'No compartida')}"
            f"<br><b>Volumen del sistema</b>　{safe(audio_label)}"
            f"<br><b>Almacenamiento</b>　{storage_label}"
            f"<br><b>Memoria RAM total</b>　{ram_label}"
            f"<br><b>Ubicación</b>　{location_label}"
            f"{specs_block}"
            "</body></html>"
        )

    def open_device_map(self):
        device = next(
            (entry for entry in self.devices if entry.get("id") == self.selected_device_id),
            None,
        )
        telemetry = (device or {}).get("telemetry") or {}
        latitude, longitude = telemetry.get("latitude"), telemetry.get("longitude")
        if latitude is None or longitude is None:
            self.map_button.setEnabled(False)
            return
        query = urlencode({"mlat": latitude, "mlon": longitude})
        url = QUrl(f"https://www.openstreetmap.org/?{query}#map=16/{latitude}/{longitude}")
        if not QDesktopServices.openUrl(url):
            QMessageBox.warning(self, "No se pudo abrir el mapa", "Revisa la aplicación predeterminada del navegador.")

    # ---- Estado del agente y vinculación ---------------------------------------------------

    _AGENT_BADGES = {
        "syncing": ("Este equipo: sincronizando", "online"),
        "error": ("Este equipo: sin conexión", "offline"),
        "unlinked": ("Este equipo: sin vincular", "offline"),
        "stopped": ("Este equipo: detenido", ""),
    }

    def _on_agent_state(self, state: str, detail: str):
        text, badge_state = self._AGENT_BADGES.get(state, ("", ""))
        self.connection_badge.setText(text)
        self.connection_badge.setToolTip(detail)
        self.connection_badge.setProperty("state", badge_state)
        self.connection_badge.style().unpolish(self.connection_badge)
        self.connection_badge.style().polish(self.connection_badge)
        if state == "syncing":
            self.link_banner.hide()
            self.sync_status.setText(
                f"Estado de este equipo enviado a las {datetime.now():%H:%M:%S}"
            )
        elif state == "error":
            self.sync_status.setText(f"No se pudo enviar el estado de este equipo. {detail}")

    def set_this_device(self, device_id: str):
        self.device_id = device_id
        self.link_banner.hide()
        self.refresh_devices()

    def show_linking(self):
        self.link_banner_text.setText("Vinculando este equipo con tu cuenta…")
        self.link_banner_button.setEnabled(False)
        self.link_banner.show()

    def show_link_error(self, message: str):
        self.link_banner_text.setText(f"No se pudo vincular este equipo: {message}")
        self.link_banner_button.setText("Reintentar")
        self.link_banner_button.setEnabled(True)
        self.link_banner.show()

    def show_unlinked(self, message: str):
        self.device_id = None
        self.link_banner_text.setText(message)
        self.link_banner_button.setText("Vincular de nuevo")
        self.link_banner_button.setEnabled(True)
        self.link_banner.show()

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

            self.location_status.setText(
                "Ubicación activada. Se actualizará mientras el cliente esté abierto."
            )
        else:
            self.location_status.setText(
                "Ubicación desactivada. La posición guardada se eliminará al sincronizar."
            )
        self.preferences.location_sharing = enabled
        self.runtime.sync_now()

    def set_wifi_ssid_sharing(self, enabled: bool):
        if enabled:
            self.wifi_ssid_status.setText(
                "Se compartirá el nombre de la red Wi-Fi activa. No se envía la contraseña."
            )
        else:
            self.wifi_ssid_status.setText(
                "El nombre de la red Wi-Fi dejará de compartirse en la próxima sincronización."
            )
        self.preferences.wifi_ssid_sharing = enabled
        self.runtime.sync_now()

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

    def dispose(self):
        """Cierra la ventana definitivamente (al cerrar sesión o salir)."""
        self._disposed = True
        self.refresh_timer.stop()
        for signal, slot in (
            (self.runtime.heartbeat_sent, self.apply_heartbeat),
            (self.runtime.state_changed, self._on_agent_state),
            (self.runtime.location_status, self.location_status.setText),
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
