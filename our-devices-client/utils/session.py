"""Sesión del usuario en la app (JWT de 24 h). Independiente de la credencial del agente."""

import json

from utils.paths import data_dir


def _session_file():
    return data_dir() / "session.json"


def save_session(token: str, user: dict):
    _session_file().write_text(json.dumps({"token": token, "user": user}), encoding="utf-8")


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
