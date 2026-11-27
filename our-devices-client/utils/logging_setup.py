"""Registros en consola y en un archivo rotativo, para poder diagnosticar sin terminal."""

import logging
from logging.handlers import RotatingFileHandler

from utils.paths import logs_dir

LOG_FILE_NAME = "ourdevices.log"


def configure_logging() -> None:
    formatter = logging.Formatter(
        "%(asctime)s [%(levelname)s] %(name)s: %(message)s", datefmt="%Y-%m-%d %H:%M:%S"
    )
    console = logging.StreamHandler()
    console.setFormatter(formatter)
    handlers: list[logging.Handler] = [console]
    try:
        file_handler = RotatingFileHandler(
            logs_dir() / LOG_FILE_NAME, maxBytes=1_000_000, backupCount=3, encoding="utf-8"
        )
        file_handler.setFormatter(formatter)
        handlers.append(file_handler)
    except OSError:
        logging.getLogger(__name__).warning("No se pudo abrir el archivo de registros.")

    root = logging.getLogger()
    root.setLevel(logging.INFO)
    root.handlers = handlers
    # requests/urllib3 registran cada conexión: demasiado ruido para el archivo.
    logging.getLogger("urllib3").setLevel(logging.WARNING)
