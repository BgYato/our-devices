import logging
from typing import Any, Callable

import requests

logger = logging.getLogger(__name__)


class ApiConnectionError(Exception):
    """No se pudo hablar con el servidor (sin red, servidor caído o tiempo agotado)."""


class ApiError(requests.HTTPError):
    """El servidor respondió con un error. `description` viene de la API cuando la envía."""

    def __init__(self, status: int, description: str | None, response: requests.Response):
        super().__init__(f"HTTP {status}: {description or 'sin detalle'}", response=response)
        self.status = status
        self.description = description


class ApiClient:
    REQUEST_TIMEOUT_SECONDS = 10

    def __init__(self, base_url: str, scheme: str = "Bearer"):
        """`scheme`: "Bearer" para la sesión del usuario, "Device" para la credencial del agente."""
        self.base_url = base_url.rstrip("/")
        self.scheme = scheme
        self.token: str | None = None
        # Recibe el token rechazado con 401 y devuelve uno renovado (o None). Solo sesión de usuario.
        self.token_refresher: Callable[[str], str | None] | None = None

    def set_token(self, token: str | None) -> None:
        self.token = token

    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self.token:
            headers["Authorization"] = f"{self.scheme} {self.token}"
        return headers

    def request(
        self,
        method: str,
        endpoint: str,
        data: dict[str, Any] | None = None,
        params: dict[str, Any] | None = None,
        timeout: float | None = None,
        _retried: bool = False,
    ) -> Any:
        url = f"{self.base_url}{endpoint}"
        sent_token = self.token
        logger.debug("%s %s", method, url)
        try:
            resp = requests.request(
                method,
                url,
                json=data,
                headers=self._headers(),
                params=params,
                timeout=timeout or self.REQUEST_TIMEOUT_SECONDS,
            )
        except requests.Timeout as error:
            raise ApiConnectionError("El servidor tardó demasiado en responder.") from error
        except requests.ConnectionError as error:
            raise ApiConnectionError("No hay conexión con el servidor.") from error

        if resp.status_code == 401 and not _retried and sent_token and self.token_refresher:
            if self.token_refresher(sent_token):
                return self.request(method, endpoint, data, params, timeout, _retried=True)

        if not resp.ok:
            description = None
            try:
                body = resp.json()
                if isinstance(body, dict):
                    description = body.get("description") or body.get("message")
            except ValueError:
                pass
            logger.warning("%s %s respondió HTTP %s: %s", method, endpoint, resp.status_code, description)
            raise ApiError(resp.status_code, description, resp)

        if resp.text:
            return resp.json()
        return {}

    def get(self, endpoint: str, params: dict[str, Any] | None = None) -> Any:
        return self.request("GET", endpoint, params=params)

    def post(self, endpoint: str, data=None, params=None, timeout: float | None = None) -> Any:
        return self.request("POST", endpoint, data=data, params=params, timeout=timeout)

    def put(self, endpoint: str, data=None, params=None) -> Any:
        return self.request("PUT", endpoint, data=data, params=params)

    def delete(self, endpoint: str, params=None) -> Any:
        return self.request("DELETE", endpoint, params=params)


def is_unauthorized(error: BaseException) -> bool:
    return isinstance(error, ApiError) and error.status == 401


def friendly_error(error: BaseException) -> str:
    """Mensaje para mostrar a una persona, sin URLs ni nombres de excepciones."""
    if isinstance(error, ApiConnectionError):
        return f"{error} Revisa tu conexión a internet e inténtalo de nuevo."
    if isinstance(error, ApiError):
        if error.status == 401:
            return error.description or "Tu sesión expiró. Inicia sesión de nuevo."
        if error.status == 429:
            return error.description or "Demasiados intentos. Espera un momento e inténtalo de nuevo."
        if error.status >= 500:
            return "El servidor tuvo un problema. Inténtalo de nuevo en unos minutos."
        return error.description or "El servidor rechazó la solicitud."
    return "Ocurrió un error inesperado. Revisa los registros para más detalles."
