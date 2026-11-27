"""Carpetas de datos de la aplicación (sesión, credencial del agente y registros)."""

from pathlib import Path

from appdirs import user_data_dir

APP_VENDOR = "OurDevices"
APP_NAME = "OurDevicesClient"


def data_dir() -> Path:
    path = Path(user_data_dir(APP_NAME, APP_VENDOR))
    path.mkdir(parents=True, exist_ok=True)
    return path


def logs_dir() -> Path:
    path = data_dir() / "logs"
    path.mkdir(parents=True, exist_ok=True)
    return path
