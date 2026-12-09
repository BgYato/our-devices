"""
A qué servidor se conecta el cliente.

Los ambientes (producción, Docker local, desarrollo local) están en `environments.json`, en la
raíz del repositorio; el ejecutable empaquetado lleva una copia junto al programa. Un
`environments.local.json` al lado ajusta valores de un solo equipo sin tocar el archivo común.

Orden de prioridad:
  1. Variables OURDEVICES_API_URL / OURDEVICES_WEB_URL (pruebas puntuales; bloquean el selector).
  2. El servidor elegido en Configuración > Avanzado (o en el login).
  3. La variable OURDEVICES_ENV.
  4. Por defecto: «production» en el ejecutable empaquetado, «local» al correr desde el código.

En el ejecutable, el selector está oculto salvo con OURDEVICES_ADVANCED=1 (ver selector_enabled).
Un servidor elegido antes con el selector se sigue usando aunque después se oculte.
"""

import json
import logging
import os
import sys
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

from PyQt6.QtCore import QSettings

logger = logging.getLogger(__name__)

CLIENT_DIR = Path(__file__).resolve().parent.parent
CUSTOM = "custom"

_ENVIRONMENT_KEY = "server/environment"
_CUSTOM_URL_KEY = "server/customUrl"
_LAST_API_URL_KEY = "server/lastApiUrl"

# Si no se encuentra environments.json, al menos producción funciona.
_FALLBACK = {
    "production": {
        "label": "Producción",
        "api_url": "https://ourdevices.bgyato.com",
        "web_url": "https://ourdevices.bgyato.com",
    }
}


@dataclass(frozen=True)
class ServerConfig:
    environment: str  # nombre del ambiente o "custom"
    label: str
    api_url: str
    web_url: str
    locked_by_env: bool = False  # fijado por OURDEVICES_API_URL: el selector no puede cambiarlo

    @property
    def host(self) -> str:
        return urlparse(self.api_url).netloc or self.api_url


def is_packaged() -> bool:
    return bool(getattr(sys, "frozen", False))


def _search_dirs() -> list[Path]:
    # Empaquetado: junto al ejecutable. Desde el código: la raíz del repositorio.
    return [Path(sys.executable).resolve().parent, CLIENT_DIR] if is_packaged() else [CLIENT_DIR.parent, CLIENT_DIR]


def _read_json(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        logger.warning("No se pudo leer %s: %s", path, error)
        return {}
    return {key: value for key, value in data.items() if isinstance(value, dict)}


def load_environments() -> dict[str, dict]:
    environments: dict[str, dict] = {}
    for directory in _search_dirs():
        if (directory / "environments.json").exists():
            environments = _read_json(directory / "environments.json")
            local = directory / "environments.local.json"
            for name, overrides in (_read_json(local) if local.exists() else {}).items():
                environments[name] = {**environments.get(name, {}), **overrides}
            break
    valid = {
        name: env for name, env in environments.items()
        if isinstance(env.get("api_url"), str) and env["api_url"].strip()
    }
    return valid or dict(_FALLBACK)


def selector_enabled() -> bool:
    """
    El selector de servidor es para desarrollo y soporte: en el ejecutable empaquetado solo se
    muestra con OURDEVICES_ADVANCED=1. Desde el código se muestra siempre.
    """
    return not is_packaged() or os.environ.get("OURDEVICES_ADVANCED") == "1"


def default_environment(environments: dict[str, dict]) -> str:
    wanted = os.environ.get("OURDEVICES_ENV") or ("production" if is_packaged() else "local")
    if wanted in environments:
        return wanted
    return "production" if "production" in environments else next(iter(environments))


def normalize_url(url: str) -> str:
    """Sin esquema: http para localhost o una IP (red local), https para un dominio."""
    url = url.strip().rstrip("/")
    if url and "://" not in url:
        host = url.split("/")[0].split(":")[0]
        local = host == "localhost" or host.replace(".", "").isdigit()
        url = f"{'http' if local else 'https'}://{url}"
    return url


def is_valid_url(url: str) -> bool:
    parsed = urlparse(normalize_url(url))
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def _config_for(name: str, environments: dict[str, dict], custom_url: str = "") -> ServerConfig:
    if name == CUSTOM and is_valid_url(custom_url):
        url = normalize_url(custom_url)
        return ServerConfig(CUSTOM, "Personalizado", url, url)
    env = environments[name]
    api_url = env["api_url"].rstrip("/")
    return ServerConfig(name, env.get("label", name), api_url, (env.get("web_url") or api_url).rstrip("/"))


def resolve(settings: QSettings | None = None) -> ServerConfig:
    settings = settings or QSettings("OurDevices", "OurDevicesClient")
    environments = load_environments()

    api_override = os.environ.get("OURDEVICES_API_URL")
    if api_override:
        api_url = normalize_url(api_override)
        web_url = normalize_url(os.environ.get("OURDEVICES_WEB_URL") or api_url)
        return ServerConfig(CUSTOM, "Variable de entorno", api_url, web_url, locked_by_env=True)

    chosen = str(settings.value(_ENVIRONMENT_KEY, "") or "")
    custom_url = str(settings.value(_CUSTOM_URL_KEY, "") or "")
    if chosen == CUSTOM and is_valid_url(custom_url):
        return _config_for(CUSTOM, environments, custom_url)
    if chosen in environments:
        return _config_for(chosen, environments)
    return _config_for(default_environment(environments), environments)


def choices() -> list[tuple[str, str, str]]:
    """(nombre, etiqueta, api_url) de cada ambiente, para el selector."""
    return [
        (name, env.get("label", name), env["api_url"].rstrip("/"))
        for name, env in load_environments().items()
    ]


def save_choice(environment: str, custom_url: str = "", settings: QSettings | None = None) -> ServerConfig:
    settings = settings or QSettings("OurDevices", "OurDevicesClient")
    settings.setValue(_ENVIRONMENT_KEY, environment)
    settings.setValue(_CUSTOM_URL_KEY, normalize_url(custom_url) if environment == CUSTOM else "")
    return resolve(settings)


def server_changed_since_last_run(config: ServerConfig, settings: QSettings | None = None) -> bool:
    """
    True si el servidor no es el de la última ejecución (por ejemplo, cambió OURDEVICES_ENV).
    La sesión y la credencial del equipo son de un servidor: con otro ya no sirven.
    """
    settings = settings or QSettings("OurDevices", "OurDevicesClient")
    previous = str(settings.value(_LAST_API_URL_KEY, "") or "")
    settings.setValue(_LAST_API_URL_KEY, config.api_url)
    return bool(previous) and previous != config.api_url
