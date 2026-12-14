import base64
import hashlib
import logging
import secrets
import threading
import time
from typing import Callable
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlencode, urlparse

import requests

from services.api import ApiClient, ApiConnectionError

logger = logging.getLogger(__name__)


class AuthService:
    def __init__(self, api: ApiClient, endpoints: dict, oidc: dict):
        self.api = api
        self.endpoints = endpoints
        self.oidc = oidc
        # Refresh token de Cuenta bgyato (scope offline_access). Rota en cada uso.
        self.refresh_token: str | None = None
        # Se llama con (access_token, refresh_token) tras cada renovación, para persistirlos.
        self.on_refreshed: Callable[[str, str | None], None] | None = None
        self._refresh_lock = threading.Lock()
        self._metadata: dict | None = None

    def _discovery(self) -> dict:
        if self._metadata is None:
            issuer = self.oidc["issuer"].rstrip("/")
            discovery = requests.get(
                f"{issuer}/.well-known/openid-configuration", timeout=15
            )
            discovery.raise_for_status()
            metadata = discovery.json()
            if metadata.get("issuer", "").rstrip("/") != issuer:
                raise ValueError("El issuer de discovery no coincide con la configuración.")
            self._metadata = metadata
        return self._metadata

    def login(self) -> str:
        client_id = self.oidc["client_id"]
        redirect_uri = self.oidc["redirect_uri"]
        metadata = self._discovery()

        verifier = secrets.token_urlsafe(64)
        challenge = base64.urlsafe_b64encode(
            hashlib.sha256(verifier.encode()).digest()
        ).rstrip(b"=").decode()
        state = secrets.token_urlsafe(32)
        callback = {}
        callback_received = False
        redirect_path = urlparse(redirect_uri).path

        class CallbackHandler(BaseHTTPRequestHandler):
            def do_GET(handler_self):
                nonlocal callback_received
                parsed = urlparse(handler_self.path)
                query = parse_qs(parsed.query)
                if parsed.path != redirect_path:
                    handler_self.send_error(404)
                    return

                if query.get("state", [""])[0] != state:
                    callback["error"] = "La validación de estado OIDC no coincide."
                elif query.get("error"):
                    callback["error"] = query.get(
                        "error_description", query["error"]
                    )[0]
                else:
                    callback["code"] = query.get("code", [""])[0]

                callback_received = True
                body = b"Acceso completado. Puedes cerrar esta ventana y volver a Our Devices."
                handler_self.send_response(200)
                handler_self.send_header("Content-Type", "text/plain; charset=utf-8")
                handler_self.send_header("Content-Length", str(len(body)))
                handler_self.end_headers()
                handler_self.wfile.write(body)

            def log_message(self, _format, *_args):
                return

        parameters = {
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            # offline_access: refresh token para renovar la sesión sin volver a abrir el navegador.
            "scope": "openid profile email offline_access",
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        }
        authorization_url = (
            f"{metadata['authorization_endpoint']}?{urlencode(parameters)}"
        )
        callback_url = urlparse(redirect_uri)
        if (
            callback_url.scheme != "http"
            or callback_url.hostname not in {"localhost", "127.0.0.1"}
            or not callback_url.port
        ):
            raise ValueError(
                "El callback de escritorio debe usar HTTP en localhost con un puerto fijo."
            )

        with HTTPServer(("127.0.0.1", callback_url.port), CallbackHandler) as server:
            server.timeout = 1
            if not webbrowser.open(authorization_url):
                raise RuntimeError("No se pudo abrir el navegador para autenticarte.")
            deadline = time.monotonic() + 300
            while not callback_received and time.monotonic() < deadline:
                server.handle_request()

        if not callback_received:
            raise TimeoutError("Se agotó el tiempo de espera del inicio de sesión.")
        if callback.get("error"):
            raise RuntimeError(callback["error"])

        response = requests.post(
            metadata["token_endpoint"],
            data={
                "grant_type": "authorization_code",
                "client_id": client_id,
                "code": callback.get("code"),
                "redirect_uri": redirect_uri,
                "code_verifier": verifier,
            },
            timeout=15,
        )
        response.raise_for_status()
        body = response.json()
        token = body.get("access_token")
        if not token:
            raise ValueError("Auth no devolvió un access token válido.")

        self.refresh_token = body.get("refresh_token")
        self.api.set_token(token)
        return token

    def refresh(self, rejected_token: str) -> str | None:
        """Renueva el access token rechazado. Devuelve None si la sesión ya no se puede renovar.

        Una sola renovación a la vez: el refresh token rota y presentar uno ya usado hace que
        Cuenta bgyato cierre toda la sesión.
        """
        with self._refresh_lock:
            if self.api.token and self.api.token != rejected_token:
                return self.api.token  # otro hilo ya lo renovó
            if not self.refresh_token:
                return None
            try:
                response = requests.post(
                    self._discovery()["token_endpoint"],
                    data={
                        "grant_type": "refresh_token",
                        "client_id": self.oidc["client_id"],
                        "refresh_token": self.refresh_token,
                    },
                    timeout=15,
                )
            except requests.RequestException as error:
                raise ApiConnectionError("No se pudo renovar la sesión con Cuenta bgyato.") from error
            if response.status_code in (400, 401):
                logger.info("Cuenta bgyato rechazó el refresh token; hay que iniciar sesión de nuevo.")
                self.refresh_token = None
                return None
            response.raise_for_status()
            body = response.json()
            token = body.get("access_token")
            if not token:
                return None
            self.refresh_token = body.get("refresh_token") or self.refresh_token
            self.api.set_token(token)
            if self.on_refreshed:
                self.on_refreshed(token, self.refresh_token)
            return token

    def revoke(self, refresh_token: str | None) -> None:
        """Revoca el refresh token (y su familia) en Cuenta bgyato. Sin errores: es de mejor esfuerzo."""
        if not refresh_token:
            return
        try:
            endpoint = self._discovery().get("revocation_endpoint")
            if endpoint:
                requests.post(
                    endpoint,
                    data={
                        "token": refresh_token,
                        "token_type_hint": "refresh_token",
                        "client_id": self.oidc["client_id"],
                    },
                    timeout=10,
                )
        except (requests.RequestException, ValueError) as error:
            logger.warning("No se pudo revocar la sesión en Cuenta bgyato: %s", error)

    def me(self) -> dict:
        return self.api.get(self.endpoints["me"])

    def logout(self) -> None:
        logout_url = (
            f"{self.oidc['issuer'].rstrip('/')}/oauth/logout?"
            f"{urlencode({'client_id': self.oidc['client_id'], 'post_logout_redirect_uri': self.oidc['post_logout_redirect_uri']})}"
        )
        if not webbrowser.open(logout_url):
            raise RuntimeError("No se pudo abrir el navegador para cerrar sesión.")
