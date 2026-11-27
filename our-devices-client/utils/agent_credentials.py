"""Credencial de larga duración con la que el agente reporta el estado de este equipo."""

import json
import logging
import os

from utils.paths import data_dir

_FILE_NAME = "agent.json"


def _file():
    return data_dir() / _FILE_NAME


def load() -> dict | None:
    """{"deviceId": str, "token": str} o None si este equipo no está vinculado."""
    path = _file()
    if not path.exists():
        return None
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        logging.warning("La credencial del agente está dañada; se ignorará.")
        return None
    if isinstance(data, dict) and data.get("deviceId") and data.get("token"):
        return data
    return None


def save(device_id: str, token: str) -> None:
    path = _file()
    path.write_text(json.dumps({"deviceId": device_id, "token": token}), encoding="utf-8")
    try:
        os.chmod(path, 0o600)  # solo el usuario actual (sin efecto en Windows)
    except OSError:
        pass


def clear() -> None:
    try:
        _file().unlink(missing_ok=True)
    except OSError:
        logging.warning("No se pudo borrar la credencial del agente.")
