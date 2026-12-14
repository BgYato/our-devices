from pathlib import Path

STYLES_DIR = Path(__file__).resolve().parents[1] / "assets" / "styles"


def load_stylesheet(name: str) -> str:
    return (STYLES_DIR / name).read_text(encoding="utf-8")
