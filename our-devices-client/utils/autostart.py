"""Iniciar OurDevices con la sesión del sistema, en segundo plano (--background)."""

import logging
import platform
import sys
from pathlib import Path

logger = logging.getLogger(__name__)

_APP_KEY = "OurDevices"
_MAIN_SCRIPT = Path(__file__).resolve().parents[1] / "main.py"


def _command() -> list[str]:
    if getattr(sys, "frozen", False):  # ejecutable empaquetado
        return [sys.executable, "--background"]
    python = Path(sys.executable)
    # En Windows, pythonw evita abrir una consola al iniciar sesión.
    pythonw = python.with_name("pythonw.exe")
    interpreter = pythonw if platform.system() == "Windows" and pythonw.exists() else python
    return [str(interpreter), str(_MAIN_SCRIPT), "--background"]


def is_supported() -> bool:
    return platform.system() in ("Windows", "Linux")


def _linux_entry() -> Path:
    return Path.home() / ".config" / "autostart" / "ourdevices.desktop"


def is_enabled() -> bool:
    try:
        if platform.system() == "Windows":
            import winreg

            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Run"
            ) as key:
                winreg.QueryValueEx(key, _APP_KEY)
                return True
        if platform.system() == "Linux":
            return _linux_entry().exists()
    except OSError:
        return False
    return False


def set_enabled(enabled: bool) -> None:
    """Lanza OSError si el sistema no permite el cambio."""
    command = _command()
    if platform.system() == "Windows":
        import winreg

        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            0,
            winreg.KEY_SET_VALUE,
        ) as key:
            if enabled:
                value = " ".join(f'"{part}"' if " " in part else part for part in command)
                winreg.SetValueEx(key, _APP_KEY, 0, winreg.REG_SZ, value)
            else:
                try:
                    winreg.DeleteValue(key, _APP_KEY)
                except FileNotFoundError:
                    pass
    elif platform.system() == "Linux":
        entry = _linux_entry()
        if enabled:
            entry.parent.mkdir(parents=True, exist_ok=True)
            exec_line = " ".join(f'"{part}"' for part in command)
            entry.write_text(
                "[Desktop Entry]\nType=Application\nName=OurDevices\n"
                f"Exec={exec_line}\nX-GNOME-Autostart-enabled=true\n",
                encoding="utf-8",
            )
        else:
            entry.unlink(missing_ok=True)
    else:
        raise OSError("El inicio automático no está disponible en este sistema.")
    logger.info("Inicio automático %s.", "activado" if enabled else "desactivado")
