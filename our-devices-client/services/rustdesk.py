"""RustDesk para el acceso remoto: detección, instalación automática, ID y conexión.

OurDevices no abre conexiones remotas por su cuenta: instala RustDesk (si el usuario lo pide),
comparte su ID (si el dueño lo activa) y abre RustDesk para conectarse a otro equipo. RustDesk
sigue pidiendo su contraseña o la aceptación en el equipo remoto, como siempre.
"""

import ctypes
import hashlib
import logging
import os
import platform
import re
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path
from time import monotonic, sleep

import requests

logger = logging.getLogger(__name__)

# Empieza por letra o número: un ID como «--help» se leería como opción de la línea de comandos.
ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{5,31}$")
DOWNLOAD_URL = "https://rustdesk.com/download"

# Instalador oficial fijado por versión y huella: si GitHub sirviera otro archivo, no se ejecuta.
# Para actualizarlo, toma el «digest» del asset .msi en la API de releases de rustdesk/rustdesk.
INSTALLER_VERSION = "1.5.5"
INSTALLER_URL = (
    "https://github.com/rustdesk/rustdesk/releases/download/1.5.5/rustdesk-1.5.5-x86_64.msi"
)
INSTALLER_SHA256 = "ce62a2b8a9071c295eb7a8661854005caeca502a27d99fee377ebc5e775efa8b"
INSTALLER_SIZE_MB = 26
_MAX_DOWNLOAD_BYTES = 64 * 1024 * 1024
_ID_WAIT_SECONDS = 90


class RustDeskError(Exception):
    """Mensaje listo para mostrar al usuario."""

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


def is_installed() -> bool:
    return find_executable() is not None


def can_install() -> bool:
    """La instalación automática es para Windows de 64 bits; en otros sistemas se instala a mano."""
    return platform.system() == "Windows" and platform.machine().lower() in ("amd64", "x86_64")


def _download_installer(target: Path) -> None:
    digest = hashlib.sha256()
    size = 0
    try:
        with requests.get(INSTALLER_URL, stream=True, timeout=30) as response:
            response.raise_for_status()
            with open(target, "wb") as output:
                for chunk in response.iter_content(chunk_size=256 * 1024):
                    size += len(chunk)
                    if size > _MAX_DOWNLOAD_BYTES:
                        raise RustDeskError("La descarga de RustDesk es más grande de lo esperado.")
                    digest.update(chunk)
                    output.write(chunk)
    except requests.RequestException as error:
        raise RustDeskError("No se pudo descargar RustDesk. Revisa la conexión a internet.") from error
    if digest.hexdigest() != INSTALLER_SHA256:
        raise RustDeskError("El instalador descargado no coincide con el oficial; no se instaló.")


def _run_elevated(executable: str, parameters: str) -> int | None:
    """Ejecuta como administrador (aviso de UAC) y espera. None si el usuario lo canceló."""
    from ctypes import wintypes

    class ShellExecuteInfo(ctypes.Structure):
        _fields_ = [
            ("cbSize", wintypes.DWORD), ("fMask", ctypes.c_ulong), ("hwnd", wintypes.HWND),
            ("lpVerb", wintypes.LPCWSTR), ("lpFile", wintypes.LPCWSTR),
            ("lpParameters", wintypes.LPCWSTR), ("lpDirectory", wintypes.LPCWSTR),
            ("nShow", ctypes.c_int), ("hInstApp", wintypes.HINSTANCE), ("lpIDList", ctypes.c_void_p),
            ("lpClass", wintypes.LPCWSTR), ("hkeyClass", wintypes.HKEY), ("dwHotKey", wintypes.DWORD),
            ("hIconOrMonitor", wintypes.HANDLE), ("hProcess", wintypes.HANDLE),
        ]

    see_mask_nocloseprocess, see_mask_noasync, sw_hide, error_cancelled = 0x40, 0x100, 0, 1223
    ctypes.windll.ole32.CoInitializeEx(None, 0x2 | 0x4)  # ShellExecuteEx lo pide en cada hilo
    info = ShellExecuteInfo(
        cbSize=ctypes.sizeof(ShellExecuteInfo), fMask=see_mask_nocloseprocess | see_mask_noasync,
        lpVerb="runas", lpFile=executable, lpParameters=parameters, nShow=sw_hide,
    )
    if not ctypes.windll.shell32.ShellExecuteExW(ctypes.byref(info)):
        if ctypes.GetLastError() == error_cancelled:
            return None
        raise RustDeskError("Windows no permitió iniciar el instalador de RustDesk.")
    try:
        ctypes.windll.kernel32.WaitForSingleObject(info.hProcess, 10 * 60 * 1000)
        code = wintypes.DWORD()
        ctypes.windll.kernel32.GetExitCodeProcess(info.hProcess, ctypes.byref(code))
        return code.value
    finally:
        ctypes.windll.kernel32.CloseHandle(info.hProcess)


def install() -> str:
    """Descarga el instalador oficial, lo verifica e instala RustDesk en silencio. Devuelve el ID.

    Windows pide permiso de administrador una vez. Bloquea varios segundos: llamar en segundo plano.
    """
    if not can_install():
        raise RustDeskError("La instalación automática solo está disponible en Windows de 64 bits.")
    workdir = Path(tempfile.mkdtemp(prefix="ourdevices-rustdesk-"))
    try:
        installer = workdir / f"rustdesk-{INSTALLER_VERSION}.msi"
        logger.info("Descargando RustDesk %s.", INSTALLER_VERSION)
        _download_installer(installer)
        windir = os.environ.get("WINDIR", r"C:\Windows")
        code = _run_elevated(str(Path(windir) / "System32" / "msiexec.exe"),
                             f'/i "{installer}" /qn /norestart')
        if code is None:
            raise RustDeskError("Se canceló el permiso de administrador; RustDesk no se instaló.")
        if code not in (0, 3010):  # 3010: instalado, pide reiniciar
            raise RustDeskError(f"El instalador de RustDesk terminó con el código {code}.")
        logger.info("RustDesk instalado (código %s).", code)
    finally:
        shutil.rmtree(workdir, ignore_errors=True)

    # El servicio tarda unos segundos en arrancar y asignar el ID.
    deadline = monotonic() + _ID_WAIT_SECONDS
    while monotonic() < deadline:
        rustdesk_id = get_id(force=True)
        if rustdesk_id:
            return rustdesk_id
        sleep(3)
    raise RustDeskError(
        "RustDesk se instaló, pero todavía no muestra su ID. Vuelve a abrir Configuración en un minuto."
    )


def connect(rustdesk_id: str) -> None:
    """Abre RustDesk para conectarse al equipo con ese ID."""
    target = normalize_id(rustdesk_id)
    executable = find_executable()
    if not target:
        raise RustDeskError("El ID de RustDesk del equipo no es válido.")
    if not executable:
        raise RustDeskError("RustDesk no está instalado en este equipo.")
    try:
        subprocess.Popen([executable, "--connect", target], close_fds=True)
    except OSError as error:
        raise RustDeskError("No se pudo abrir RustDesk.") from error
