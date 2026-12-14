"""Sesión del usuario en la app (tokens de Cuenta bgyato). Independiente de la credencial del agente."""

import json

from utils.paths import data_dir


def _session_file():
    return data_dir() / "session.json"


def save_session(token: str, user: dict, refresh_token: str | None = None):
    payload = {"token": token, "user": user, "refresh_token": refresh_token}
    _session_file().write_text(json.dumps(payload), encoding="utf-8")


def load_session():
    f = _session_file()
    if not f.exists():
        return None
    try:
        data = json.loads(f.read_text(encoding="utf-8"))
    except Exception:
        return None
    return data if isinstance(data, dict) and data.get("token") else None


def clear_session():
    f = _session_file()
    if f.exists():
        f.unlink()
