import json
import logging
import os
import sys
from pathlib import Path

from PyQt6.QtCore import QSettings, QUrl
from PyQt6.QtGui import QDesktopServices

from PyQt6.QtWidgets import QApplication, QMessageBox

from services.agent import AgentService
from services.agent_runtime import AgentRuntime
from services.api import ApiClient, friendly_error, is_unauthorized
from services.auth import AuthService
from services.device_specs_service import DeviceSpecsService
from services.devices import DevicesService
from services.linking import LinkResult, link_this_device, revoke_device_credential
from services.update_manager import UpdateManager
from ui.branding import brand_icon
from ui.dashboard_window import DashboardWindow
from ui.login_window import LoginWindow
from ui.server_dialog import ServerDialog
from ui.tasks import run_in_background
from ui.tray import TrayController
from utils import agent_credentials, server_config
from utils.logging_setup import configure_logging
from utils.preferences import Preferences
from utils.session import clear_session, load_session, save_session
from utils.single_instance import SingleInstance
from version import APP_VERSION

CLIENT_DIR = Path(__file__).resolve().parent
CONFIG = json.loads((CLIENT_DIR / "config.json").read_text(encoding="utf-8"))
# Las direcciones del servidor no van aquí: salen de environments.json (ver utils/server_config.py).
ENDPOINTS = CONFIG["endpoints"]

logger = logging.getLogger("ourdevices")

class OurDevicesApp:
    """
    Coordina las ventanas, la bandeja y el agente.

    Hay dos credenciales independientes:
      - la sesión OIDC del usuario para ver y gestionar dispositivos en la ventana;
      - la credencial del equipo, con la que el agente sigue reportando aunque esa sesión expire.
    """

    def __init__(self, qt_app: QApplication, start_in_background: bool = False):
        self.qt_app = qt_app
        self.start_in_background = start_in_background
        self.preferences = Preferences()
        self.server = server_config.resolve()
        logger.info("Servidor: %s (%s).", self.server.label, self.server.api_url)
        if server_config.server_changed_since_last_run(self.server):
            # La sesión y la credencial del equipo eran de otro servidor.
            logger.info("Cambió el servidor desde la última ejecución: se cierra la sesión anterior.")
            self._forget_account()
        self.user_api = ApiClient(self.server.api_url, scheme="Bearer")
        self.agent_api = ApiClient(self.server.api_url, scheme="Device")
        self.auth = AuthService(self.user_api, ENDPOINTS, CONFIG["oidc"])
        self.auth.on_refreshed = self._persist_refreshed_tokens
        self.user_api.token_refresher = self.auth.refresh
        self.devices = DevicesService(self.user_api, ENDPOINTS)
        self.specs = DeviceSpecsService(self.user_api, ENDPOINTS)
        self.runtime = AgentRuntime(AgentService(self.agent_api, ENDPOINTS), self.preferences)
        self.runtime.state_changed.connect(self._on_agent_state)
        self.runtime.credential_rejected.connect(self._on_credential_rejected)

        self.tray = TrayController()
        self.tray.open_requested.connect(self.show_main_window)
        self.tray.open_web_requested.connect(
            lambda: QDesktopServices.openUrl(QUrl(f"{self.server.web_url}/dashboard"))
        )
        self.tray.pause_toggled.connect(self.set_paused)
        self.tray.quit_requested.connect(self.quit)

        self.updates = UpdateManager(self.server.web_url, APP_VERSION, self.preferences, self._window_visible)
        self.updates.update_ready.connect(self._on_update_ready)
        self.updates.install_requested.connect(self._on_install_requested)
        self.tray.update_requested.connect(lambda: self.updates.install(background=not self._window_visible()))

        self.login_window: LoginWindow | None = None
        self.dashboard: DashboardWindow | None = None
        self.user: dict | None = None
        self._quitting = False

    # ---- Arranque -------------------------------------------------------------------------

    def start(self) -> None:
        self._announce_new_version()
        self.updates.start()
        credentials = agent_credentials.load()
        if credentials:
            self._start_agent(credentials["deviceId"], credentials["token"])
            # Al iniciar con el sistema (--background) solo queda el icono de la bandeja.
            if self.start_in_background and self.tray.available:
                logger.info("Iniciado en segundo plano.")
                return

        session = load_session()
        if session and session.get("user"):
            # Se abre con el usuario guardado y la primera consulta confirma la sesión;
            # si expiró, el panel vuelve al login sin detener el agente.
            self._restore_tokens(session)
            self._open_dashboard(session["user"])
            if not credentials:
                self.link_device()
        else:
            self._show_login()

    def _start_agent(self, device_id: str, token: str) -> None:
        self.agent_api.set_token(token)
        if self.preferences.sync_paused:
            self.runtime.mark_paused(device_id)
        else:
            self.runtime.start(device_id)

    def set_paused(self, paused: bool) -> None:
        if not self.runtime.device_id:
            return
        self.preferences.sync_paused = paused
        if paused:
            self.runtime.pause()
        else:
            self.runtime.resume()

    # ---- Ventanas -------------------------------------------------------------------------

    def show_main_window(self) -> None:
        window = self.dashboard or self.login_window
        if window is None:
            # Tras iniciar en segundo plano todavía no hay ventana.
            session = load_session()
            if session and session.get("user"):
                self._restore_tokens(session)
                self._open_dashboard(session["user"])
            else:
                self._show_login()
            return
        window.showNormal()
        window.raise_()
        window.activateWindow()

    def _show_login(self, notice: str | None = None) -> None:
        if self.dashboard:
            self.dashboard.dispose()
            self.dashboard = None
        if self.login_window is None:
            self.login_window = LoginWindow(
                self.auth,
                link_device=lambda: link_this_device(self.devices, self.specs),
                agent_running=self.runtime.is_running,
                on_close=self._on_window_closed,
                web_url=self.server.web_url,
                server_label=self._server_label(),
                on_change_server=self._change_server_action(),
            )
            self.login_window.logged_in.connect(self._on_logged_in)
        self.login_window.set_notice(notice)
        self.login_window.show()
        self.login_window.raise_()

    def _open_dashboard(self, user: dict) -> None:
        self.user = user
        if self.login_window:
            self.login_window.dispose()
            self.login_window = None
        self.dashboard = DashboardWindow(
            user,
            devices_service=self.devices,
            specs_service=self.specs,
            runtime=self.runtime,
            preferences=self.preferences,
            web_url=self.server.web_url,
            tray_available=self.tray.available,
            on_logout=self.logout,
            on_session_expired=self.handle_user_session_expired,
            on_link_requested=self.link_device,
            on_close=self._on_window_closed,
            on_toggle_pause=self.set_paused,
            server_label=self._server_label(),
            on_change_server=self._change_server_action(),
            update_manager=self.updates,
        )
        self.dashboard.resize(1180, 760)
        self.dashboard.show()

    def _on_window_closed(self) -> bool:
        """Devuelve True si la ventana debe ocultarse (la app sigue en la bandeja)."""
        if self._quitting:
            return False
        # Vinculado (enviando o en pausa): la app sigue en la bandeja.
        if self.tray.available and self.runtime.device_id and self.preferences.run_in_background:
            self.tray.notify_running_in_background()
            return True
        self.quit()
        return False

    # ---- Sesión y vinculación -------------------------------------------------------------

    def _restore_tokens(self, session: dict) -> None:
        self.user_api.set_token(session["token"])
        self.auth.refresh_token = session.get("refresh_token")

    def _persist_refreshed_tokens(self, token: str, refresh_token: str | None) -> None:
        """Guarda el par renovado: el refresh token anterior ya no sirve."""
        session = load_session()
        if session and session.get("user"):
            save_session(token, session["user"], refresh_token)

    def _end_refresh_session(self) -> None:
        """Olvida el refresh token y lo revoca en Cuenta bgyato sin bloquear la interfaz."""
        refresh_token, self.auth.refresh_token = self.auth.refresh_token, None
        if refresh_token:
            run_in_background(lambda: self.auth.revoke(refresh_token))

    def _on_logged_in(self, user: dict, token: str, link: LinkResult | None, link_error: str | None):
        save_session(token, user, self.auth.refresh_token)
        self._open_dashboard(user)
        if link:
            self._on_linked(link)
        elif link_error:
            self.dashboard.show_link_error(link_error)

    def link_device(self) -> None:
        """Vincula (o vuelve a vincular) este equipo con la sesión actual del usuario."""
        if self.dashboard:
            self.dashboard.show_linking()

        def on_error(error: Exception) -> None:
            if is_unauthorized(error):
                self.handle_user_session_expired()
                return
            logger.warning("No se pudo vincular el equipo: %s", error)
            if self.dashboard:
                self.dashboard.show_link_error(friendly_error(error))

        run_in_background(lambda: link_this_device(self.devices, self.specs), self._on_linked, on_error)

    def _on_linked(self, link: LinkResult) -> None:
        # Vincular es una acción explícita del usuario: reanuda el envío si estaba en pausa.
        self.preferences.sync_paused = False
        credentials = agent_credentials.load()
        if credentials:
            self._start_agent(credentials["deviceId"], credentials["token"])
        if self.dashboard:
            self.dashboard.set_this_device(link.device_id)
        if link.newly_registered:
            name = link.device.get("customName") or link.device.get("name") or "este equipo"
            self.tray.notify("Equipo vinculado", f"«{name}» quedó vinculado a tu cuenta.")

    def handle_user_session_expired(self) -> None:
        clear_session()
        self.auth.refresh_token = None
        self.user_api.set_token(None)
        notice = "Tu sesión expiró. Inicia sesión de nuevo para ver tus dispositivos."
        if self.runtime.is_running():
            notice += " Mientras tanto, este equipo sigue enviando su estado."
        self._show_login(notice)

    def logout(self) -> None:
        device_id = self.runtime.device_id
        self.runtime.reset()
        self.preferences.sync_paused = False
        agent_credentials.clear()
        if device_id and self.user_api.token:
            # Con una copia de la sesión, que se borra a continuación.
            api = ApiClient(self.server.api_url, scheme="Bearer")
            api.set_token(self.user_api.token)
            run_in_background(lambda: revoke_device_credential(DevicesService(api, ENDPOINTS), device_id))
        clear_session()
        self._end_refresh_session()
        self.user_api.set_token(None)
        self.agent_api.set_token(None)
        self.user = None
        self.auth.logout()
        self._show_login("Cerraste sesión. Este equipo dejó de enviar su estado.")

    # ---- Servidor ---------------------------------------------------------------------------

    def _server_label(self) -> str:
        return f"{self.server.label} · {self.server.host}"

    def _forget_account(self) -> None:
        clear_session()
        self._end_refresh_session()
        agent_credentials.clear()
        self.preferences.sync_paused = False

    def _change_server_action(self):
        """El selector solo se ofrece si está habilitado (oculto para usuarios finales)."""
        return self.change_server if server_config.selector_enabled() else None

    def change_server(self, parent=None) -> None:
        if self.server.locked_by_env:
            QMessageBox.information(
                parent,
                "Servidor",
                "El servidor está fijado con la variable OURDEVICES_API_URL. Quítala para "
                "elegirlo desde aquí.",
            )
            return
        dialog = ServerDialog(self.server, signed_in=bool(self.user or self.runtime.device_id), parent=parent)
        if dialog.exec() and dialog.selected:
            self._switch_server(dialog.selected)

    def _switch_server(self, new_server: server_config.ServerConfig) -> None:
        """Cierra la cuenta del servidor anterior y vuelve al login apuntando al nuevo."""
        logger.info("Cambio de servidor: %s -> %s.", self.server.api_url, new_server.api_url)
        device_id = self.runtime.device_id
        self.runtime.reset()  # avisa la desconexión al servidor anterior
        if device_id and self.user_api.token:
            api = ApiClient(self.server.api_url, scheme="Bearer")
            api.set_token(self.user_api.token)
            run_in_background(lambda: revoke_device_credential(DevicesService(api, ENDPOINTS), device_id))
        self._forget_account()
        self.server = new_server
        self.updates.set_web_url(new_server.web_url)
        server_config.server_changed_since_last_run(new_server)  # recuerda el servidor nuevo
        self.user_api.base_url = new_server.api_url
        self.agent_api.base_url = new_server.api_url
        self.user_api.set_token(None)
        self.agent_api.set_token(None)
        self.user = None
        if self.login_window:  # se recrea para mostrar el servidor nuevo
            self.login_window.dispose()
            self.login_window = None
        self._show_login(f"Ahora usas el servidor {self._server_label()}. Inicia sesión con tu cuenta de ese servidor.")

    def _on_credential_rejected(self, message: str) -> None:
        agent_credentials.clear()
        self.agent_api.set_token(None)
        self.runtime.device_id = None
        self.tray.notify("Equipo desvinculado", message + " Abre OurDevices para vincularlo de nuevo.", warning=True)
        if self.dashboard:
            self.dashboard.show_unlinked(message)

    def _on_agent_state(self, state: str, detail: str) -> None:
        self.tray.set_state(state, detail)

    # ---- Actualizaciones ------------------------------------------------------------------

    def _window_visible(self) -> bool:
        return any(window is not None and window.isVisible() for window in (self.dashboard, self.login_window))

    def _on_update_ready(self, info) -> None:
        self.tray.set_update_available(info.version)
        # Si se va a instalar sola (ventana cerrada), no hace falta avisar antes.
        if self._window_visible() or not self.preferences.auto_update:
            self.tray.notify(
                "Actualización disponible",
                f"La versión {info.version} de OurDevices está lista. Instálala desde el menú de la bandeja "
                "o desde Configuración.",
            )

    def _on_install_requested(self, background: bool) -> None:
        logger.info("Se cierra para instalar la actualización (en segundo plano: %s).", background)
        self.quit()

    def _announce_new_version(self) -> None:
        """Tras actualizarse, avisa una vez en la bandeja con qué versión arrancó."""
        settings = QSettings("OurDevices", "OurDevicesClient")
        previous = settings.value("updates/lastRunVersion", "", type=str)
        settings.setValue("updates/lastRunVersion", APP_VERSION)
        if previous and previous != APP_VERSION:
            from services.updater import is_newer

            if is_newer(APP_VERSION, previous):
                self.tray.notify("OurDevices se actualizó", f"Ahora tienes la versión {APP_VERSION}.")

    # ---- Salida ---------------------------------------------------------------------------

    def quit(self) -> None:
        if self._quitting:
            return
        self._quitting = True
        # Unos segundos para que el servidor sepa que el equipo se desconectó.
        self.runtime.stop(send_disconnect=True, wait_seconds=4)
        self.tray.hide()
        for window in (self.dashboard, self.login_window):
            if window:
                window.dispose()
        self.qt_app.quit()


def self_test() -> int:
    """
    `--self-test`: comprueba que el ejecutable empaquetado tiene sus archivos y módulos, sin abrir
    ventanas ni tocar la sesión. Lo usa el script de empaquetado.
    """
    from ui.style import load_stylesheet

    qt_app = QApplication.instance() or QApplication(sys.argv)
    server = server_config.resolve()
    assert load_stylesheet("dashboard.qss") and load_stylesheet("login.qss"), "faltan los estilos"
    assert ENDPOINTS.get("heartbeat_device"), "config.json incompleto"
    brand_icon()
    # Con --windowed no hay consola (stdout es None): basta el código de salida.
    print(
        f"OurDevices {APP_VERSION} OK · servidor {server.label} ({server.api_url}) · "
        f"empaquetado={server_config.is_packaged()} · selector={server_config.selector_enabled()}",
        file=sys.stdout or open(os.devnull, "w"),
    )
    del qt_app
    return 0


def main() -> None:
    if "--self-test" in sys.argv:
        sys.exit(self_test())
    configure_logging()
    qt_app = QApplication(sys.argv)
    qt_app.setApplicationName("OurDevices")
    qt_app.setOrganizationName("OurDevices")
    qt_app.setApplicationVersion(APP_VERSION)
    qt_app.setWindowIcon(brand_icon())
    qt_app.setQuitOnLastWindowClosed(False)

    instance = SingleInstance()
    if not instance.acquire():
        logger.info("OurDevices ya estaba abierto; se mostró la ventana existente.")
        return

    app = OurDevicesApp(qt_app, start_in_background="--background" in sys.argv)
    instance.activation_requested.connect(app.show_main_window)
    try:
        app.start()
    except Exception:
        logger.exception("Error al iniciar OurDevices.")
        QMessageBox.critical(
            None,
            "OurDevices no pudo iniciar",
            "Ocurrió un error inesperado al abrir la aplicación. Revisa los registros en "
            "la carpeta de datos de OurDevices.",
        )
        return
    sys.exit(qt_app.exec())


if __name__ == "__main__":
    main()
