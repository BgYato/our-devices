from pathlib import Path
import sys


def bundled_path(relative_path: str) -> Path:
    bundle_root = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
    return bundle_root / relative_path


def config_path() -> Path:
    if getattr(sys, "frozen", False):
        external_config = Path(sys.executable).resolve().parent / "config.json"
        if external_config.is_file():
            return external_config
    return bundled_path("config.json")