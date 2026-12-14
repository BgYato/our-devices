"""Envío periódico del estado de este equipo, independiente de las ventanas y de la sesión."""

import logging
import threading
from datetime import datetime
from time import monotonic

from PyQt6.QtCore import QObject, pyqtSignal

from services.agent import AgentService
from services.api import ApiError, friendly_error
from utils.preferences import Preferences

logger = logging.getLogger(__name__)


class _Control:
    """Estado de una ejecución del hilo; cada start() crea uno nuevo."""

    def __init__(self):
        self.stop = threading.Event()
        self.wake = threading.Event()
        self.send_disconnect = True


class AgentRuntime(QObject):
    """
    Corre en un hilo daemon (no bloquea la interfaz ni el cierre de la app) y avisa con señales,
    que Qt entrega en el hilo principal.

    Estados: "stopped", "starting", "syncing" (último envío correcto), "error" (falló el último envío, se
    reintenta), "paused" (el usuario pausó el envío) y "unlinked" (la credencial fue rechazada:
    hay que vincular el equipo de nuevo).
    """

    INTERVAL_SECONDS = 30

    heartbeat_sent = pyqtSignal(dict)
    state_changed = pyqtSignal(str, str)  # estado, detalle legible
    credential_rejected = pyqtSignal(str)
    location_status = pyqtSignal(str)

    def __init__(self, agent_service: AgentService, preferences: Preferences, parent=None):
        super().__init__(parent)
        self.agent_service = agent_service
        self.preferences = preferences
        self.device_id: str | None = None
        self.state = "stopped"
        self.state_detail = ""
        self.last_success: datetime | None = None
        self._thread: threading.Thread | None = None
        self._control: _Control | None = None

    def is_running(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def start(self, device_id: str) -> None:
        if self.is_running():
            if device_id == self.device_id:
                return
            self.stop(send_disconnect=False)
        self.device_id = device_id
        self._control = _Control()
        self._thread = threading.Thread(
            target=self._run, args=(device_id, self._control), name="agent-heartbeat", daemon=True
        )
        self._thread.start()
        self._set_state("starting", "Enviando el primer reporte…")
        logger.info("Agente iniciado para el equipo %s.", device_id)

    def pause(self) -> None:
        """Deja de enviar y avisa la desconexión para que la web lo muestre desconectado ya."""
        self.stop(send_disconnect=True)
        self._set_state("paused", "El envío está en pausa.")

    def mark_paused(self, device_id: str) -> None:
        """Al arrancar con la pausa guardada: el equipo está vinculado pero no envía."""
        self.device_id = device_id
        self._set_state("paused", "El envío está en pausa.")

    def reset(self) -> None:
        """Detiene el envío y olvida el equipo (al cerrar sesión)."""
        self.stop(send_disconnect=True)
        self.device_id = None
        self.last_success = None
        self._set_state("stopped", "")

    def resume(self) -> None:
        if self.device_id:
            self.start(self.device_id)

    def sync_now(self) -> None:
        """Adelanta el próximo envío (por ejemplo, tras cambiar una opción de privacidad)."""
        if self._control:
            self._control.wake.set()

    def stop(self, send_disconnect: bool = True, wait_seconds: float = 0) -> None:
        """
        Detiene el envío. Con `send_disconnect` avisa al servidor que el equipo se desconectó.
        `wait_seconds` > 0 solo al salir de la app, para dar tiempo a ese último aviso.
        """
        if not self._thread or not self._control:
            return
        self._control.send_disconnect = send_disconnect
        self._control.stop.set()
        self._control.wake.set()
        if wait_seconds:
            self._thread.join(wait_seconds)
        self._thread = None
        self._control = None
        self._set_state("stopped", "")

    def _set_state(self, state: str, detail: str) -> None:
        self.state, self.state_detail = state, detail
        self.state_changed.emit(state, detail)

    def _run(self, device_id: str, control: "_Control") -> None:
        stop, wake = control.stop, control.wake

        def set_state(state: str, detail: str) -> None:
            if not stop.is_set():  # tras stop() el estado ya es "stopped"
                self._set_state(state, detail)

        while not stop.is_set():
            started_at = monotonic()
            try:
                share_location = self.preferences.location_sharing
                response = self.agent_service.send_heartbeat(
                    device_id,
                    share_location,
                    self.preferences.wifi_ssid_sharing,
                    self.preferences.remote_access,
                )
                if stop.is_set():
                    break
                location_warning = response.pop("_locationWarning", None)
                location_updated = response.pop("_locationUpdated", False)
                if share_location and (location_warning or location_updated):
                    self.location_status.emit(
                        f"No se pudo leer la ubicación: {location_warning}"
                        if location_warning
                        else f"Ubicación actualizada a las {datetime.now():%H:%M}. "
                        "Se vuelve a leer cada 10 min o al cambiar de red."
                    )
                self.last_success = datetime.now()
                set_state("syncing", "")
                self.heartbeat_sent.emit(response)
            except ApiError as error:
                if error.status in (401, 403):
                    logger.warning("El servidor rechazó la credencial del equipo: %s", error.description)
                    message = (
                        "Este equipo ya no está vinculado a tu cuenta (se eliminó desde la web "
                        "o se cerró la sesión del agente)."
                    )
                    set_state("unlinked", message)
                    self.credential_rejected.emit(message)
                    return  # sin aviso de desconexión: la credencial ya no sirve
                logger.warning("Falló el envío del estado: %s", error)
                set_state("error", friendly_error(error))
            except Exception as error:
                logger.exception("Falló el envío del estado del equipo.")
                set_state("error", friendly_error(error))

            remaining = max(0.0, self.INTERVAL_SECONDS - (monotonic() - started_at))
            wake.wait(remaining)
            wake.clear()

        if control.send_disconnect:
            try:
                self.agent_service.disconnect(device_id)
            except Exception as error:
                logger.warning("No se pudo avisar la desconexión del equipo: %s", error)
