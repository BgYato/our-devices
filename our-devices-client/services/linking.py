"""Vincula este equipo con la cuenta: lo registra si hace falta y obtiene su credencial."""

import logging
from dataclasses import dataclass

from services.device_specs_service import DeviceSpecsService
from services.devices import DevicesService
from utils import agent_credentials
from utils.device_id_manager import DeviceIdManager
from utils.system_info import SystemInfo
from version import APP_VERSION

logger = logging.getLogger(__name__)


@dataclass
class LinkResult:
    device_id: str
    device: dict
    newly_registered: bool


def link_this_device(devices: DevicesService, specs: DeviceSpecsService) -> LinkResult:
    """Bloqueante: llamar con run_in_background. Requiere la sesión del usuario."""
    device_id = DeviceIdManager.get_device_id()
    device = devices.get_device(device_id) if device_id else None
    newly_registered = False

    if device:
        device_type_name = SystemInfo.get_device_type_name()
        if device.get("deviceTypeName") != device_type_name:
            device = devices.update_device(device_id, {"deviceTypeName": device_type_name})
    else:
        if device_id:
            logger.info("El equipo guardado no existe en esta cuenta; se registrará de nuevo.")
            DeviceIdManager.clear_device_id()
        # Sin alias: la web muestra el nombre del equipo (hostname) y el usuario puede
        # ponerle uno. Antes todos quedaban como "PC de <nombre>" y no se distinguían.
        device = devices.register_device(SystemInfo.get_device_info())
        device_id = device.get("id")
        if not device_id:
            raise ValueError("La API no devolvió el ID del equipo registrado.")
        DeviceIdManager.save_device_id(device_id)
        newly_registered = True

    try:
        if specs.get_specs(device_id) is None:
            specs.register_specs(SystemInfo.get_device_specs(device_id, client_version=APP_VERSION))
    except Exception as error:  # las especificaciones son opcionales
        logger.warning("No se pudieron registrar las especificaciones: %s", error)

    token = devices.issue_agent_token(device_id)
    agent_credentials.save(device_id, token)
    return LinkResult(device_id=device_id, device=device, newly_registered=newly_registered)


def revoke_device_credential(devices: DevicesService, device_id: str) -> None:
    """Anula en el servidor la credencial del equipo (si la sesión aún lo permite)."""
    try:
        devices.revoke_agent_token(device_id)
    except Exception as error:
        logger.warning("No se pudo anular la credencial en el servidor: %s", error)
