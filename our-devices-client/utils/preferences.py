"""Preferencias de este equipo, guardadas con QSettings."""

from PyQt6.QtCore import QSettings

_LOCATION = "privacy/locationSharing"
_WIFI_SSID = "privacy/wifiSsidSharing"
_REMOTE_ACCESS = "privacy/remoteAccess"
_RUN_IN_BACKGROUND = "behavior/runInBackgroundOnClose"
_SYNC_PAUSED = "behavior/syncPaused"
_AUTO_UPDATE = "updates/autoInstall"


class Preferences:
    def __init__(self):
        self._settings = QSettings("OurDevices", "OurDevicesClient")
        self._migrate_legacy_keys()

    def _migrate_legacy_keys(self) -> None:
        # Antes la privacidad se guardaba por usuario ("locationSharing/<userId>"); ahora es
        # del equipo, porque el agente reporta aunque no haya una sesión abierta.
        for legacy_group, key in (("locationSharing", _LOCATION), ("wifiSsidSharing", _WIFI_SSID)):
            if self._settings.contains(key):
                continue
            self._settings.beginGroup(legacy_group)
            enabled = any(
                self._settings.value(child, False, type=bool) for child in self._settings.childKeys()
            )
            self._settings.endGroup()
            if enabled:
                self._settings.setValue(key, True)
        if not self._settings.contains(_RUN_IN_BACKGROUND) and self._settings.contains(
            "runInBackgroundOnClose"
        ):
            self._settings.setValue(
                _RUN_IN_BACKGROUND, self._settings.value("runInBackgroundOnClose", type=bool)
            )

    def _get(self, key: str, default: bool) -> bool:
        return bool(self._settings.value(key, default, type=bool))

    @property
    def location_sharing(self) -> bool:
        return self._get(_LOCATION, False)

    @location_sharing.setter
    def location_sharing(self, value: bool) -> None:
        self._settings.setValue(_LOCATION, bool(value))

    @property
    def wifi_ssid_sharing(self) -> bool:
        return self._get(_WIFI_SSID, False)

    @wifi_ssid_sharing.setter
    def wifi_ssid_sharing(self, value: bool) -> None:
        self._settings.setValue(_WIFI_SSID, bool(value))

    @property
    def remote_access(self) -> bool:
        """Permitir el acceso remoto con el agente de MeshCentral. Apagado por defecto."""
        return self._get(_REMOTE_ACCESS, False)

    @remote_access.setter
    def remote_access(self, value: bool) -> None:
        self._settings.setValue(_REMOTE_ACCESS, bool(value))

    @property
    def run_in_background(self) -> bool:
        # Por defecto sí: es un agente de monitoreo; cerrar la ventana no debe apagarlo.
        return self._get(_RUN_IN_BACKGROUND, True)

    @run_in_background.setter
    def run_in_background(self, value: bool) -> None:
        self._settings.setValue(_RUN_IN_BACKGROUND, bool(value))

    @property
    def sync_paused(self) -> bool:
        return self._get(_SYNC_PAUSED, False)

    @sync_paused.setter
    def sync_paused(self, value: bool) -> None:
        self._settings.setValue(_SYNC_PAUSED, bool(value))

    @property
    def auto_update(self) -> bool:
        """Instalar las actualizaciones solo, con la ventana cerrada. Activado por defecto."""
        return self._get(_AUTO_UPDATE, True)

    @auto_update.setter
    def auto_update(self, value: bool) -> None:
        self._settings.setValue(_AUTO_UPDATE, bool(value))
