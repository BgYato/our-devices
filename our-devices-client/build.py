"""
Empaqueta el cliente de escritorio con PyInstaller: genera el ejecutable OurDevices (OurDevices.exe
en Windows) en dist/OurDevices/ y un .zip listo para distribuir.

Uso, con el entorno virtual del cliente activo:
    pip install -r requirements-build.txt
    python build.py [--notes "Qué cambió en esta versión"] [--publish]

Para publicar la versión (actualización automática de los clientes instalados), el .zip y latest.json de
dist/releases/ van a la carpeta client-releases/ junto a compose.yaml, que el nginx de la web sirve en
/downloads/client/. Si el servidor Docker corre en este mismo equipo, --publish los copia allí. Si no,
cópialos a mano a esa carpeta del servidor. Si compilas la misma versión en Windows y en Linux,
latest.json reúne los dos .zip.

PyInstaller no compila para otro sistema: el .exe de Windows se genera en Windows y el binario
de Linux, en Linux.

El ejecutable usa el ambiente «production» de environments.json y oculta el selector de servidor
(se muestra con la variable OURDEVICES_ADVANCED=1). environments.json se copia junto al
ejecutable, así se puede revisar o ajustar sin recompilar.
"""

import argparse
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

CLIENT_DIR = Path(__file__).resolve().parent
REPO_DIR = CLIENT_DIR.parent
#: Carpeta que sirve el nginx de la web (compose.yaml). --publish copia allí la versión.
PUBLISH_DIR = REPO_DIR / "client-releases"
BUILD_DIR = CLIENT_DIR / "build"
DIST_DIR = CLIENT_DIR / "dist"
APP_NAME = "OurDevices"
_qt_app = None

# En Windows, con la salida redirigida (admin.ps1, una tubería), Python escribe en cp1252 y caracteres
# como «→» o «✓» la hacen fallar. Se fuerza UTF-8 y, si algo no cabe, se reemplaza en vez de romper.
for _stream in (sys.stdout, sys.stderr):
    if _stream is not None and hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")
IS_WINDOWS = platform.system() == "Windows"


def fail(message: str) -> None:
    print(f"\n✗ {message}", file=sys.stderr)
    sys.exit(1)


def check_requirements() -> None:
    if sys.prefix == sys.base_prefix:
        fail(
            "Ejecuta este script con el entorno virtual del cliente activo, para no empaquetar ni "
            "instalar nada en el Python del sistema:\n"
            "  python -m venv venv\n"
            "  venv\\Scripts\\activate   (Windows)  |  source venv/bin/activate   (Linux/macOS)\n"
            "  pip install -r requirements-build.txt"
        )
    try:
        import PyInstaller  # noqa: F401
        import PyQt6  # noqa: F401
    except ImportError as error:
        fail(f"Falta una dependencia ({error.name}). Instala: pip install -r requirements-build.txt")
    if not (REPO_DIR / "environments.json").exists():
        fail("No se encontró environments.json en la raíz del repositorio.")


def app_version() -> str:
    namespace: dict = {}
    exec((CLIENT_DIR / "version.py").read_text(encoding="utf-8"), namespace)
    return namespace["APP_VERSION"]


def make_icon() -> Path | None:
    """Genera el icono del ejecutable con el mismo dibujo de la app (ui/branding.py)."""
    if not IS_WINDOWS:
        return None  # PyInstaller solo aplica el icono en Windows (y en macOS, con .icns)
    os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
    sys.path.insert(0, str(CLIENT_DIR))
    from PyQt6.QtGui import QImageWriter
    from PyQt6.QtWidgets import QApplication

    from ui.branding import brand_pixmap

    global _qt_app  # debe seguir viva mientras se dibuja el icono
    _qt_app = QApplication.instance() or QApplication([])
    BUILD_DIR.mkdir(exist_ok=True)
    supported = {bytes(fmt).decode() for fmt in QImageWriter.supportedImageFormats()}
    suffix = "ico" if IS_WINDOWS and "ico" in supported else "png"
    if IS_WINDOWS and suffix != "ico":
        print("  (Qt no puede escribir .ico en este equipo: el ejecutable usará el icono por defecto)")
        return None
    path = BUILD_DIR / f"icon.{suffix}"
    if not brand_pixmap(256).save(str(path), suffix.upper()):
        print("  (no se pudo generar el icono; se usará el de por defecto)")
        return None
    return path


def running_from(folder: Path) -> list[tuple[int, str]]:
    """Procesos cuyo ejecutable está dentro de folder (p. ej. OurDevices abierto desde dist/)."""
    try:
        import psutil
    except ImportError:
        return []
    folder = folder.resolve()
    found = []
    for process in psutil.process_iter(["pid", "name", "exe"]):
        try:
            exe = process.info.get("exe")
            if exe and folder in Path(exe).resolve().parents:
                found.append((process.info["pid"], process.info.get("name") or Path(exe).name))
        except (psutil.Error, OSError, ValueError):
            continue
    return found


def clean_previous_build() -> None:
    """
    Borra dist/OurDevices antes de PyInstaller. En Windows no se pueden borrar los archivos de un programa
    en marcha: si OurDevices está abierto desde ahí, se dice cuál cerrar. Si el bloqueo es pasajero
    (el antivirus revisando archivos recién creados), se reintenta unos segundos.
    """
    app_dir = DIST_DIR / APP_NAME
    if not app_dir.exists():
        return
    running = running_from(app_dir)
    if running:
        listed = ", ".join(f"{name} (PID {pid})" for pid, name in running)
        fail(
            f"OurDevices está abierto desde {app_dir} y Windows no deja reemplazar sus archivos: {listed}.\n"
            "  Ciérralo (icono de la bandeja → «Salir de OurDevices») y vuelve a empaquetar.\n"
            "  Consejo: para usarlo, copia la carpeta a otro sitio (p. ej. %LOCALAPPDATA%\\Programs\\OurDevices)\n"
            "  en vez de abrirlo desde dist\\, que se borra en cada empaquetado."
        )
    last_error = None
    for _ in range(5):
        try:
            shutil.rmtree(app_dir)
            return
        except OSError as error:
            last_error = error
            time.sleep(2)
    fail(
        f"No se pudo borrar el empaquetado anterior ({app_dir}): {last_error}.\n"
        "  Algún programa tiene abiertos sus archivos (OurDevices, una ventana del Explorador en esa carpeta\n"
        "  o el antivirus). Ciérralo o borra la carpeta a mano y vuelve a intentarlo."
    )


def run_pyinstaller(icon: Path | None) -> Path:
    separator = os.pathsep
    args = [
        sys.executable, "-m", "PyInstaller", str(CLIENT_DIR / "main.py"),
        "--name", APP_NAME,
        "--windowed",  # sin consola
        "--onedir",  # arranca más rápido que --onefile y da menos falsos positivos de antivirus
        "--noconfirm", "--clean",
        "--distpath", str(DIST_DIR),
        "--workpath", str(BUILD_DIR / "pyinstaller"),
        "--specpath", str(BUILD_DIR),
        "--add-data", f"{CLIENT_DIR / 'config.json'}{separator}.",
        "--add-data", f"{CLIENT_DIR / 'assets'}{separator}assets",
        "--add-data", f"{REPO_DIR / 'environments.json'}{separator}.",
    ]
    if icon:
        args += ["--icon", str(icon)]
    if IS_WINDOWS:
        # Se importan dentro de funciones o con import_module: PyInstaller no los ve solo.
        args += [
            "--hidden-import", "pycaw.pycaw",
            "--collect-submodules", "winrt.windows.devices.geolocation",
            "--hidden-import", "wmi",
        ]
    print("→ PyInstaller…")
    subprocess.run(args, check=True, cwd=CLIENT_DIR)
    app_dir = DIST_DIR / APP_NAME
    # Copia editable junto al ejecutable: tiene prioridad sobre la que va dentro del paquete.
    shutil.copy2(REPO_DIR / "environments.json", app_dir / "environments.json")
    return app_dir


def self_test(app_dir: Path) -> None:
    executable = app_dir / (f"{APP_NAME}.exe" if IS_WINDOWS else APP_NAME)
    print(f"→ Probando {executable.name} --self-test…")
    env = {**os.environ, "QT_QPA_PLATFORM": "offscreen"}
    env.pop("OURDEVICES_ADVANCED", None)
    env.pop("OURDEVICES_API_URL", None)
    env.pop("OURDEVICES_ENV", None)
    result = subprocess.run([str(executable), "--self-test"], env=env, capture_output=True, text=True,
                            encoding="utf-8", errors="replace", timeout=60)
    if result.returncode != 0:
        fail(f"El ejecutable no pasó la prueba (código {result.returncode}).\n{result.stdout}\n{result.stderr}")
    print(f"  {result.stdout.strip() or 'OK'}")


def platform_key() -> str:
    """Mismo formato que services/updater.platform_key(): windows-amd64, linux-x86_64..."""
    system = {"Windows": "windows", "Darwin": "macos"}.get(platform.system(), "linux")
    return f"{system}-{platform.machine().lower()}"


def make_zip(app_dir: Path, version: str) -> Path:
    archive = DIST_DIR / f"{APP_NAME}-{version}-{platform_key()}"
    print("→ Comprimiendo…")
    return Path(shutil.make_archive(str(archive), "zip", root_dir=DIST_DIR, base_dir=app_dir.name))


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def publish(archive: Path, version: str, notes: str) -> Path:
    """
    Deja en dist/releases/ el .zip y latest.json, que leen los clientes para actualizarse.
    Si latest.json ya era de esta versión (otro sistema), le suma este build; si era de otra, lo reemplaza.
    """
    releases = DIST_DIR / "releases"
    releases.mkdir(parents=True, exist_ok=True)
    feed = releases / "latest.json"
    try:
        current = json.loads(feed.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        current = {}
    builds = current.get("builds", {}) if current.get("version") == version else {}
    for stale in releases.glob(f"{APP_NAME}-*.zip"):
        if not stale.name.startswith(f"{APP_NAME}-{version}-"):
            stale.unlink()
    shutil.copy2(archive, releases / archive.name)
    builds[platform_key()] = {"file": archive.name, "sha256": sha256_of(archive), "size": archive.stat().st_size}
    feed.write_text(json.dumps({
        "version": version,
        "notes": notes or current.get("notes", "") if current.get("version") == version else notes,
        "publishedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "builds": builds,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return releases


def publish_locally(releases: Path, version: str) -> Path:
    """Copia la versión a client-releases/ (servidor Docker en este equipo): los clientes la ven al momento."""
    PUBLISH_DIR.mkdir(exist_ok=True)
    for stale in PUBLISH_DIR.glob(f"{APP_NAME}-*.zip"):
        if not stale.name.startswith(f"{APP_NAME}-{version}-"):
            stale.unlink()
    for item in releases.iterdir():
        if item.suffix == ".zip":
            shutil.copy2(item, PUBLISH_DIR / item.name)
    # latest.json al final: así ningún cliente lo lee antes de que el .zip esté completo.
    shutil.copy2(releases / "latest.json", PUBLISH_DIR / "latest.json")
    return PUBLISH_DIR


def main() -> None:
    parser = argparse.ArgumentParser(description="Empaqueta y prepara la publicación del cliente.")
    parser.add_argument("--notes", default="", help="Qué cambió en esta versión (se muestra a los usuarios).")
    parser.add_argument("--publish", action="store_true",
                        help="Copia la versión a client-releases/ (si el servidor Docker corre en este equipo).")
    options = parser.parse_args()
    check_requirements()
    version = app_version()
    print(f"Empaquetando {APP_NAME} {version} para {platform.system()}…")
    icon = make_icon()
    clean_previous_build()
    app_dir = run_pyinstaller(icon)
    self_test(app_dir)
    archive = make_zip(app_dir, version)
    releases = publish(archive, version, options.notes)
    print(f"\n✓ Listo.\n  Carpeta: {app_dir}\n  Zip:     {archive}")
    if options.publish:
        target = publish_locally(releases, version)
        print(f"  Publicada en {target}: los equipos con OurDevices 1.3.0 o posterior se actualizarán solos.")
    else:
        print(f"  Para publicarla: python build.py --publish, o copia el contenido de {releases} a client-releases/.")


if __name__ == "__main__":
    main()
