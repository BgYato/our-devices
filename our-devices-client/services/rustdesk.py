"""Detección de RustDesk y de su ID, para el acceso remoto desde la web de OurDevices.

OurDevices no abre conexiones remotas por su cuenta: solo comparte el ID de RustDesk (si el
dueño lo activa) para que la web muestre «Conectar». RustDesk sigue pidiendo su contraseña
o la aceptación en este equipo, como siempre.
"""

import logging
import os
import platform
import re
import shutil
import subprocess
import threading
from pathlib import Path
from time import monotonic

logger = logging.getLogger(__name__)

ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{6,32}$")
DOWNLOAD_URL = "https://rustdesk.com/download"

_CACHE_SECONDS = 600
_lock = threading.Lock()
_cached: tuple[float, str | None] | None = None


def find_executable() -> str | None:
    """Ruta del ejecutable de RustDesk, o None si no está instalado."""
    system = platform.system()
    candidates: list[Path] = []
    if system == "Windows":
        for base in (os.environ.get("ProgramFiles"), os.environ.get("ProgramFiles(x86)"),
                     os.environ.get("LOCALAPPDATA")):
            if base:
                candidates.append(Path(base) / "RustDesk" / "rustdesk.exe")
    elif system == "Darwin":
        candidates.append(Path("/Applications/RustDesk.app/Contents/MacOS/RustDesk"))
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    return shutil.which("rustdesk")


def normalize_id(raw: str | None) -> str | None:
    """RustDesk muestra el ID con espacios («123 456 789»): se guardan solo los caracteres."""
    if not raw:
        return None
    value = re.sub(r"\s+", "", raw.strip().strip("'\""))
    return value if ID_PATTERN.match(value) else None


def _id_from_cli(executable: str) -> str | None:
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)  # sin consola emergente en Windows
    try:
        result = subprocess.run(
            [executable, "--get-id"], capture_output=True, text=True, timeout=10, creationflags=flags
        )
    except (OSError, subprocess.SubprocessError) as error:
        logger.info("No se pudo consultar el ID de RustDesk: %s", error)
        return None
    for line in reversed(result.stdout.splitlines()):
        value = normalize_id(line)
        if value:
            return value
    return None


def _config_files() -> list[Path]:
    system = platform.system()
    if system == "Windows":
        files = []
        if os.environ.get("APPDATA"):
            files.append(Path(os.environ["APPDATA"]) / "RustDesk" / "config" / "RustDesk.toml")
        # Instalado como servicio, la configuración vive en el perfil de LocalService.
        windir = os.environ.get("WINDIR", r"C:\Windows")
        files.append(Path(windir) / "ServiceProfiles" / "LocalService" / "AppData" / "Roaming"
                     / "RustDesk" / "config" / "RustDesk.toml")
        return files
    if system == "Darwin":
        return [Path.home() / "Library" / "Preferences" / "com.carriez.RustDesk" / "RustDesk.toml"]
    return [Path.home() / ".config" / "rustdesk" / "RustDesk.toml"]


def _id_from_config() -> str | None:
    """Respaldo: versiones antiguas guardan el ID en claro (`id = '...'`); las nuevas lo cifran."""
    for path in _config_files():
        try:
            text = path.read_text(encoding="utf-8")
        except OSError:
            continue
        match = re.search(r"^\s*id\s*=\s*['\"]([^'\"]+)['\"]", text, re.MULTILINE)
        value = normalize_id(match.group(1)) if match else None
        if value:
            return value
    return None


def get_id(force: bool = False) -> str | None:
    """ID de RustDesk de este equipo, o None si no está instalado o no se pudo leer.

    Se guarda 10 minutos en memoria: el agente reporta cada 30 s y el ID casi nunca cambia.
    """
    global _cached
    with _lock:
        if not force and _cached and monotonic() - _cached[0] < _CACHE_SECONDS:
            return _cached[1]
        executable = find_executable()
        value = (_id_from_cli(executable) if executable else None) or _id_from_config()
        if executable and not value:
            logger.info("RustDesk está instalado pero no se pudo leer su ID.")
        _cached = (monotonic(), value)
        return value
