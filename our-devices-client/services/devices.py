import logging
from typing import Any

from services.api import ApiClient, ApiError

logger = logging.getLogger(__name__)


class DevicesService:
    """Llamadas con la sesión del usuario: listar, registrar y vincular dispositivos."""

    def __init__(self, api: ApiClient, endpoints: dict[str, str]):
        self.api = api
        self.endpoints = endpoints

    # Rutas nuevas con valor por defecto: un config.json anterior no las trae.
    _DEFAULT_ENDPOINTS = {
        "remote_agent": "/remote-access/agent",
        "device_remote": "/devices/{deviceId}/remote",
    }

    def _endpoint(self, key: str) -> str:
        return self.endpoints.get(key) or self._DEFAULT_ENDPOINTS[key]

    def _path(self, key: str, device_id: str) -> str:
        return self._endpoint(key).replace("{deviceId}", device_id)

    def list_mine(self) -> list[dict[str, Any]]:
        devices = self.api.get(self.endpoints["devices_me"])
        if not isinstance(devices, list):
            raise TypeError("La API devolvió un formato inválido para la lista de dispositivos.")
        return devices

    def register_device(self, device_data: dict) -> dict[str, Any]:
        logger.info("Registrando este equipo como %s", device_data.get("name"))
        return self.api.post(self.endpoints["register_device"], device_data)

    def update_device(self, device_id: str, device_data: dict) -> dict[str, Any]:
        return self.api.put(self.endpoints["update_device"], device_data, params={"id": device_id})

    def get_device(self, device_id: str) -> dict[str, Any] | None:
        try:
            return self.api.get(self._path("get_device", device_id))
        except ApiError as error:
            if error.status == 404:
                return None
            raise

    def issue_agent_token(self, device_id: str) -> str:
        response = self.api.post(self._path("agent_token", device_id))
        token = response.get("token") if isinstance(response, dict) else None
        if not token:
            raise ValueError("La API no devolvió la credencial del equipo.")
        return token

    def revoke_agent_token(self, device_id: str) -> None:
        self.api.delete(self._path("agent_token", device_id))

    def remote_agent(self) -> dict[str, Any]:
        """Dirección de descarga del agente de MeshCentral para el grupo de la cuenta."""
        response = self.api.get(self._endpoint("remote_agent"))
        if not isinstance(response, dict) or not response.get("downloadUrl"):
            raise ValueError("La API no devolvió la dirección del agente de acceso remoto.")
        return response

    def remote_session(self, device_id: str) -> dict[str, Any]:
        """Dirección de MeshCentral para abrir la sesión remota de un equipo."""
        response = self.api.get(self._path("device_remote", device_id))
        return response if isinstance(response, dict) else {}
