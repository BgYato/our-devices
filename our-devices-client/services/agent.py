import logging
from typing import Any

from services.api import ApiClient
from services.location import LocationService, LocationUnavailableError

logger = logging.getLogger(__name__)


class AgentService:
    """Llamadas que hace el agente con la credencial del equipo (no con la sesión del usuario)."""

    def __init__(self, api: ApiClient, endpoints: dict[str, str]):
        self.api = api
        self.endpoints = endpoints

    def send_heartbeat(
        self, device_id: str, share_location: bool = False, share_wifi_ssid: bool = False
    ) -> dict[str, Any]:
        from utils.system_info import SystemInfo

        endpoint = self.endpoints["heartbeat_device"].replace("{deviceId}", device_id)
        telemetry = SystemInfo.get_telemetry(share_wifi_ssid)
        telemetry["locationSharingEnabled"] = share_location
        telemetry["latitude"] = None
        telemetry["longitude"] = None
        telemetry["locationAccuracyMeters"] = None
        location_warning = None
        if share_location:
            try:
                location = LocationService.get_current_location()
                telemetry["latitude"] = location["latitude"]
                telemetry["longitude"] = location["longitude"]
                telemetry["locationAccuracyMeters"] = location["accuracyMeters"]
            except LocationUnavailableError as error:
                logger.warning("No se pudo actualizar la ubicación: %s", error)
                location_warning = str(error)

        response = self.api.post(endpoint, telemetry)
        if location_warning and isinstance(response, dict):
            response["_locationWarning"] = location_warning
        return response

    def disconnect(self, device_id: str) -> None:
        endpoint = self.endpoints["disconnect_device"].replace("{deviceId}", device_id)
        self.api.post(endpoint, timeout=3)
