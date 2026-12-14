import logging
from time import monotonic
from typing import Any

from services.api import ApiClient
from services.location import LocationService, LocationUnavailableError

logger = logging.getLogger(__name__)


class AgentService:
    """Llamadas que hace el agente con la credencial del equipo (no con la sesión del usuario)."""

    # Un PC casi nunca se mueve: leer la ubicación en cada reporte (30 s) solo gastaba batería.
    LOCATION_REFRESH_SECONDS = 10 * 60

    def __init__(self, api: ApiClient, endpoints: dict[str, str]):
        self.api = api
        self.endpoints = endpoints
        self._location_read_at: float | None = None
        self._location_ip: str | None = None
        self._was_sharing_location = False

    def _location_due(self, ip_address: str | None) -> bool:
        """Toca leerla: al activarla, al cambiar de red o cada LOCATION_REFRESH_SECONDS."""
        return (
            not self._was_sharing_location
            or self._location_read_at is None
            or ip_address != self._location_ip
            or monotonic() - self._location_read_at >= self.LOCATION_REFRESH_SECONDS
        )

    def send_heartbeat(
        self,
        device_id: str,
        share_location: bool = False,
        share_wifi_ssid: bool = False,
        share_remote_access: bool = False,
    ) -> dict[str, Any]:
        from services import rustdesk
        from utils.system_info import SystemInfo

        endpoint = self.endpoints["heartbeat_device"].replace("{deviceId}", device_id)
        telemetry = SystemInfo.get_telemetry(share_wifi_ssid)
        # Sin coordenadas, el servidor conserva las anteriores (y su hora de captura).
        telemetry["locationSharingEnabled"] = share_location
        telemetry["latitude"] = None
        telemetry["longitude"] = None
        telemetry["locationAccuracyMeters"] = None
        # Desactivado (o sin RustDesk instalado), el servidor borra el ID que tuviera guardado.
        telemetry["remoteAccessEnabled"] = share_remote_access
        telemetry["rustdeskId"] = rustdesk.get_id() if share_remote_access else None
        location_warning = None
        location_updated = False
        if share_location and self._location_due(telemetry.get("ipAddress")):
            try:
                location = LocationService.get_current_location()
                telemetry["latitude"] = location["latitude"]
                telemetry["longitude"] = location["longitude"]
                telemetry["locationAccuracyMeters"] = location["accuracyMeters"]
                self._location_read_at = monotonic()
                self._location_ip = telemetry.get("ipAddress")
                location_updated = True
            except LocationUnavailableError as error:
                logger.warning("No se pudo actualizar la ubicación: %s", error)
                location_warning = str(error)
                self._location_read_at = None  # se reintenta en el próximo reporte
        self._was_sharing_location = share_location

        response = self.api.post(endpoint, telemetry)
        if isinstance(response, dict):
            if location_warning:
                response["_locationWarning"] = location_warning
            response["_locationUpdated"] = location_updated
        return response

    def disconnect(self, device_id: str) -> None:
        endpoint = self.endpoints["disconnect_device"].replace("{deviceId}", device_id)
        self.api.post(endpoint, timeout=3)
