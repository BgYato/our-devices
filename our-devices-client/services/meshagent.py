"""Agente de MeshCentral para el acceso remoto: detección e instalación automática.

OurDevices no abre conexiones remotas por su cuenta: instala el agente de MeshCentral del servidor
propio (si el usuario lo pide) en el grupo de su cuenta. Desde la web o desde otro equipo, el dueño
abre la sesión remota en MeshCentral, en el navegador.
"""

import ctypes
import logging
import os
import platform
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path
from time import monotonic, sleep
from urllib.parse import urlparse

import requests

logger = logging.getLogger(__name__)

SERVICE_NAME = "Mesh Agent"
_UNIX_AGENT = Path("/usr/local/mesh_services/meshagent/meshagent")
_MAX_DOWNLOAD_BYTES = 50 * 1024 * 1024
_INSTALL_WAIT_SECONDS = 60
_CACHE_SECONDS = 300


class MeshAgentError(Exception):
    """Mensaje listo para mostrar al usuario."""


_lock = threading.Lock()
_cached: tuple[float, bool] | None = None


def _windows_executable() -> Path | None:
    for base in (os.environ.get("ProgramFiles"), os.environ.get("ProgramW6432")):
        if base:
            candidate = Path(base) / "Mesh Agent" / "MeshAgent.exe"
            if candidate.is_file():
                return candidate
    return None


def _windows_service_exists() -> bool:
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)  # sin consola emergente
    try:
        result = subprocess.run(["sc", "query", SERVICE_NAME], capture_output=True, text=True,
                                timeout=10, creationflags=flags)
    except (OSError, subprocess.SubprocessError) as error:
        logger.info("No se pudo consultar el servicio del agente: %s", error)
        return False
    return result.returncode == 0


def _linux_unit_exists() -> bool:
    if not shutil.which("systemctl"):
        return False
    try:
        result = subprocess.run(["systemctl", "status", "meshagent"], capture_output=True,
                                text=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return False
    return result.returncode in (0, 3)  # 3: la unidad existe pero está detenida


def _detect() -> bool:
    system = platform.system()
    if system == "Windows":
        return _windows_service_exists() or _windows_executable() is not None
    if system == "Linux":
        return _UNIX_AGENT.is_file() or _linux_unit_exists()
    if system == "Darwin":
        return _UNIX_AGENT.is_file()
    return False


def is_installed(force: bool = False) -> bool:
    """Si el agente está instalado. Se guarda 5 minutos en memoria: el agente reporta cada 30 s."""
    global _cached
    with _lock:
        if not force and _cached and monotonic() - _cached[0] < _CACHE_SECONDS:
            return _cached[1]
        value = _detect()
        _cached = (monotonic(), value)
        return value


def can_install() -> bool:
    """La instalación automática es para Windows de 64 bits; en otros sistemas se instala a mano."""
    return platform.system() == "Windows" and platform.machine().lower() in ("amd64", "x86_64")


def _download_agent(url: str, target: Path) -> None:
    if urlparse(url).scheme != "https":
        raise MeshAgentError("El servidor dio una dirección de descarga no segura; no se instaló.")
    size = 0
    try:
        with requests.get(url, stream=True, timeout=30) as response:
            response.raise_for_status()
            with open(target, "wb") as output:
                for chunk in response.iter_content(chunk_size=256 * 1024):
                    size += len(chunk)
                    if size > _MAX_DOWNLOAD_BYTES:
                        raise MeshAgentError("La descarga del agente es más grande de lo esperado.")
                    output.write(chunk)
    except requests.RequestException as error:
        raise MeshAgentError(
            "No se pudo descargar el agente de acceso remoto. Revisa la conexión a internet."
        ) from error
    if size == 0:
        raise MeshAgentError("El servidor devolvió un agente vacío; no se instaló.")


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
        raise MeshAgentError("Windows no permitió iniciar el instalador del agente.")
    try:
        ctypes.windll.kernel32.WaitForSingleObject(info.hProcess, 10 * 60 * 1000)
        code = wintypes.DWORD()
        ctypes.windll.kernel32.GetExitCodeProcess(info.hProcess, ctypes.byref(code))
        return code.value
    finally:
        ctypes.windll.kernel32.CloseHandle(info.hProcess)


def install(download_url: str) -> bool | None:
    """Descarga el agente del servidor de la cuenta y lo instala como servicio de Windows.

    Devuelve True si quedó instalado y None si el usuario canceló el permiso de administrador.
    Windows lo pide una vez. Bloquea varios segundos: llamar en segundo plano.
    """
    if not can_install():
        raise MeshAgentError("La instalación automática solo está disponible en Windows de 64 bits.")
    workdir = Path(tempfile.mkdtemp(prefix="ourdevices-meshagent-"))
    try:
        agent = workdir / "MeshAgent-OurDevices.exe"
        logger.info("Descargando el agente de acceso remoto.")
        _download_agent(download_url, agent)
        code = _run_elevated(str(agent), "-fullinstall")
        if code is None:
            return None
        if code != 0:
            raise MeshAgentError(f"El instalador del agente terminó con el código {code}.")
        logger.info("Agente de acceso remoto instalado.")
    finally:
        shutil.rmtree(workdir, ignore_errors=True)

    # El servicio tarda unos segundos en registrarse.
    deadline = monotonic() + _INSTALL_WAIT_SECONDS
    while monotonic() < deadline:
        if is_installed(force=True):
            return True
        sleep(3)
    raise MeshAgentError(
        "El instalador terminó, pero el servicio del agente no aparece. Reinicia el equipo e "
        "inténtalo de nuevo."
    )
