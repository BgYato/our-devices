"""
Actualización automática del cliente empaquetado.

El servidor publica en <web_url>/downloads/client/ un latest.json (lo genera build.py) y el .zip de cada
sistema. Este módulo, sin Qt (lo usa services/update_manager.py):
  1. consulta latest.json y decide si hay una versión más nueva para este sistema;
  2. descarga el .zip a la carpeta de datos, verifica su SHA-256 y lo descomprime a una carpeta aparte;
  3. lanza un script que espera a que la app se cierre, respalda la carpeta del programa, copia los
     archivos nuevos (conservando environments.json, editable), vuelve atrás si la copia falla y abre
     la app otra vez.

Solo se instala en el ejecutable empaquetado: desde el código fuente se informa, pero no se toca nada.
"""

from __future__ import annotations

import hashlib
import logging
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from dataclasses import dataclass
from pathlib import Path

import requests

logger = logging.getLogger(__name__)

APP_NAME = "OurDevices"
FEED_PATH = "/downloads/client/latest.json"
#: Archivos de la carpeta del programa que el usuario puede haber editado: no se reemplazan.
PRESERVED_FILES = ("environments.json",)
MAX_DOWNLOAD_BYTES = 500 * 1024 * 1024
_TIMEOUT = (10, 60)
_VERSION = re.compile(r"^\d+(\.\d+){0,3}$")
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_FILE_NAME = re.compile(r"^[A-Za-z0-9._-]+\.zip$")


class UpdateError(Exception):
    """Algo impidió buscar, descargar o instalar la actualización (mensaje legible)."""


@dataclass(frozen=True)
class UpdateInfo:
    version: str
    url: str
    sha256: str
    size: int | None
    notes: str


def parse_version(value: str) -> tuple[int, ...]:
    if not isinstance(value, str) or not _VERSION.match(value.strip()):
        raise ValueError(f"versión no válida: {value!r}")
    parts = [int(part) for part in value.strip().split(".")]
    return tuple(parts + [0] * (4 - len(parts)))


def is_newer(candidate: str, current: str) -> bool:
    try:
        return parse_version(candidate) > parse_version(current)
    except ValueError:
        return False


def platform_key() -> str:
    """Mismo nombre que usa build.py en el .zip: windows-amd64, linux-x86_64..."""
    system = {"Windows": "windows", "Darwin": "macos"}.get(platform.system(), "linux")
    return f"{system}-{platform.machine().lower()}"


def feed_url(web_url: str) -> str:
    return web_url.rstrip("/") + FEED_PATH


def can_install() -> bool:
    return bool(getattr(sys, "frozen", False))


def install_dir() -> Path:
    return Path(sys.executable).resolve().parent


def updates_dir() -> Path:
    if os.name == "nt":
        base = Path(os.getenv("LOCALAPPDATA") or os.getenv("APPDATA") or Path.home())
    else:
        base = Path(os.getenv("XDG_CACHE_HOME") or Path.home() / ".cache")
    path = base / APP_NAME / "updates"
    path.mkdir(parents=True, exist_ok=True)
    return path


def parse_feed(data: object, feed: str, current: str, key: str | None = None) -> UpdateInfo | None:
    """De latest.json a UpdateInfo, si hay una versión más nueva con build para este sistema."""
    if not isinstance(data, dict):
        raise UpdateError("El servidor de actualizaciones respondió algo inesperado.")
    version = data.get("version")
    if not isinstance(version, str) or not _VERSION.match(version):
        raise UpdateError("El servidor de actualizaciones no indica una versión válida.")
    if not is_newer(version, current):
        return None
    build = (data.get("builds") or {}).get(key or platform_key())
    if not isinstance(build, dict):
        logger.info("La versión %s no tiene build para %s.", version, key or platform_key())
        return None
    file_name, sha256 = build.get("file"), str(build.get("sha256", "")).lower()
    if not isinstance(file_name, str) or not _FILE_NAME.match(file_name) or not _SHA256.match(sha256):
        raise UpdateError("La información de la actualización está incompleta.")
    size = build.get("size") if isinstance(build.get("size"), int) else None
    notes = data.get("notes") if isinstance(data.get("notes"), str) else ""
    # El .zip va junto a latest.json, en el mismo servidor.
    return UpdateInfo(version, feed.rsplit("/", 1)[0] + "/" + file_name, sha256, size, notes[:2000])


def check(web_url: str, current: str) -> UpdateInfo | None:
    feed = feed_url(web_url)
    try:
        response = requests.get(feed, timeout=_TIMEOUT, headers={"Cache-Control": "no-cache"})
    except requests.RequestException as error:
        raise UpdateError("No se pudo consultar si hay actualizaciones.") from error
    if response.status_code == 404:
        return None  # el servidor aún no publica actualizaciones
    if not response.ok:
        raise UpdateError(f"El servidor de actualizaciones respondió {response.status_code}.")
    try:
        data = response.json()
    except ValueError as error:
        raise UpdateError("El servidor de actualizaciones no devolvió un JSON válido.") from error
    return parse_feed(data, feed, current)


def download(info: UpdateInfo) -> Path:
    """Descarga y verifica el .zip. Si ya estaba descargado y verificado, lo reutiliza."""
    target = updates_dir() / f"{APP_NAME}-{info.version}.zip"
    if target.exists() and _sha256(target) == info.sha256:
        return target
    partial = target.with_suffix(".part")
    digest = hashlib.sha256()
    received = 0
    try:
        with requests.get(info.url, stream=True, timeout=_TIMEOUT) as response:
            if not response.ok:
                raise UpdateError(f"La descarga respondió {response.status_code}.")
            with partial.open("wb") as file:
                for chunk in response.iter_content(chunk_size=256 * 1024):
                    received += len(chunk)
                    if received > MAX_DOWNLOAD_BYTES:
                        raise UpdateError("La actualización es demasiado grande.")
                    digest.update(chunk)
                    file.write(chunk)
    except requests.RequestException as error:
        partial.unlink(missing_ok=True)
        raise UpdateError("Se interrumpió la descarga de la actualización.") from error
    except UpdateError:
        partial.unlink(missing_ok=True)
        raise
    if digest.hexdigest() != info.sha256:
        partial.unlink(missing_ok=True)
        raise UpdateError("La actualización descargada no coincide con la publicada (huella SHA-256).")
    partial.replace(target)
    return target


def extract(archive: Path, version: str) -> Path:
    """Descomprime en updates/<versión>/ y devuelve la carpeta con el programa (OurDevices/)."""
    staging = updates_dir() / version
    shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True)
    root = staging.resolve()
    with zipfile.ZipFile(archive) as bundle:
        for member in bundle.infolist():
            destination = (staging / member.filename).resolve()
            if root not in destination.parents and destination != root:
                raise UpdateError("La actualización contiene rutas no válidas.")
        bundle.extractall(staging)
    app = staging / APP_NAME
    executable = app / (f"{APP_NAME}.exe" if os.name == "nt" else APP_NAME)
    if not executable.is_file():
        raise UpdateError("La actualización no contiene el ejecutable de OurDevices.")
    if os.name != "nt":
        executable.chmod(0o755)
    return app


def is_writable(directory: Path) -> bool:
    try:
        with tempfile.NamedTemporaryFile(dir=directory, prefix=".ourdevices-write-test-"):
            return True
    except OSError:
        return False


def launch_installer(new_app: Path, background: bool) -> None:
    """
    Lanza el script que reemplaza el programa cuando este proceso termine. Quien llama debe cerrar
    la app justo después (el script espera hasta 2 minutos).
    """
    if not can_install():
        raise UpdateError("Las actualizaciones solo se instalan en la versión empaquetada.")
    target = install_dir()
    if not is_writable(target):
        raise UpdateError(
            f"No hay permiso para escribir en {target}. Descarga la versión nueva desde el panel web "
            "o mueve OurDevices a una carpeta de tu usuario."
        )
    work = updates_dir()
    backup = work / "backup"
    executable = target / Path(sys.executable).name
    args = ["--background"] if background else []
    log = work / "install.log"
    if os.name == "nt":
        script = work / "install.ps1"
        script.write_text(_windows_script(os.getpid(), new_app, target, backup, executable, args, log), encoding="utf-8-sig")
        flags = subprocess.CREATE_NO_WINDOW | subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
        subprocess.Popen(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
             "-WindowStyle", "Hidden", "-File", str(script)],
            creationflags=flags, close_fds=True,
        )
    else:
        script = work / "install.sh"
        script.write_text(_posix_script(os.getpid(), new_app, target, backup, executable, args, log), encoding="utf-8")
        script.chmod(0o700)
        subprocess.Popen(["/bin/sh", str(script)], start_new_session=True, close_fds=True)
    logger.info("Instalador lanzado: %s → %s.", new_app, target)


def _ps(value: object) -> str:
    """Literal de PowerShell entre comillas simples."""
    return "'" + str(value).replace("'", "''") + "'"


def _windows_script(pid: int, source: Path, target: Path, backup: Path, executable: Path,
                    args: list[str], log: Path) -> str:
    preserved = " ".join(PRESERVED_FILES)
    arguments = ", ".join(_ps(arg) for arg in args) or ""
    start = (f"Start-Process -FilePath {_ps(executable)} -ArgumentList @({arguments})" if args
             else f"Start-Process -FilePath {_ps(executable)}")
    return f"""$ErrorActionPreference = 'Continue'
Start-Transcript -Path {_ps(log)} -Force | Out-Null
try {{ Wait-Process -Id {pid} -Timeout 120 -ErrorAction SilentlyContinue }} catch {{}}
Start-Sleep -Seconds 1
if (Test-Path {_ps(backup)}) {{ Remove-Item {_ps(backup)} -Recurse -Force }}
robocopy {_ps(target)} {_ps(backup)} /E /R:3 /W:1 /NFL /NDL /NJH /NP | Out-Null
$copied = $LASTEXITCODE
if ($copied -ge 8) {{
  Write-Output "No se pudo respaldar ($copied): no se actualiza."
}} else {{
  robocopy {_ps(source)} {_ps(target)} /E /R:5 /W:2 /XF {preserved} /NFL /NDL /NJH /NP | Out-Null
  $installed = $LASTEXITCODE
  if ($installed -ge 8) {{
    Write-Output "Falló la copia ($installed): se restaura la versión anterior."
    robocopy {_ps(backup)} {_ps(target)} /E /R:5 /W:2 /NFL /NDL /NJH /NP | Out-Null
  }} else {{
    Write-Output "Actualización instalada."
  }}
}}
{start}
Stop-Transcript | Out-Null
"""


def _sh(value: object) -> str:
    return "'" + str(value).replace("'", "'\\''") + "'"


def _posix_script(pid: int, source: Path, target: Path, backup: Path, executable: Path,
                  args: list[str], log: Path) -> str:
    excludes = " ".join(f"! -name {_sh(name)}" for name in PRESERVED_FILES)
    arguments = " ".join(_sh(arg) for arg in args)
    return f"""#!/bin/sh
exec >{_sh(log)} 2>&1
i=0
while kill -0 {pid} 2>/dev/null && [ $i -lt 120 ]; do sleep 1; i=$((i+1)); done
rm -rf {_sh(backup)}
if cp -a {_sh(target)} {_sh(backup)}; then
  if (cd {_sh(source)} && find . -mindepth 1 -maxdepth 1 {excludes} -exec cp -a {{}} {_sh(target)}/ \\;); then
    echo "Actualización instalada."
  else
    echo "Falló la copia: se restaura la versión anterior."
    cp -a {_sh(backup)}/. {_sh(target)}/
  fi
else
  echo "No se pudo respaldar: no se actualiza."
fi
nohup {_sh(executable)} {arguments} >/dev/null 2>&1 &
"""


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def cleanup(current: str) -> None:
    """Tras arrancar una versión nueva: borra descargas viejas (conserva el respaldo y el registro)."""
    try:
        for entry in updates_dir().iterdir():
            if entry.name in ("backup", "install.log"):
                continue
            if entry.is_dir() or entry.suffix in (".zip", ".part", ".ps1", ".sh"):
                if entry.is_dir():
                    shutil.rmtree(entry, ignore_errors=True)
                else:
                    entry.unlink(missing_ok=True)
    except OSError as error:
        logger.debug("No se pudo limpiar la carpeta de actualizaciones: %s", error)
