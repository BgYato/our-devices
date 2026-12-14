import base64
import hashlib
import secrets
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlencode, urlparse

import requests

from services.api import ApiClient


class AuthService:
    def __init__(self, api: ApiClient, endpoints: dict, oidc: dict):
        self.api = api
        self.endpoints = endpoints
        self.oidc = oidc

    def login(self) -> str:
        issuer = self.oidc["issuer"].rstrip("/")
        client_id = self.oidc["client_id"]
        redirect_uri = self.oidc["redirect_uri"]
        discovery = requests.get(
            f"{issuer}/.well-known/openid-configuration", timeout=15
        )
        discovery.raise_for_status()
        metadata = discovery.json()
        if metadata.get("issuer", "").rstrip("/") != issuer:
            raise ValueError("El issuer de discovery no coincide con la configuración.")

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
            "scope": "openid profile email",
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
        token = response.json().get("access_token")
        if not token:
            raise ValueError("Auth no devolvió un access token válido.")

        self.api.set_token(token)
        return token

    def me(self) -> dict:
        return self.api.get(self.endpoints["me"])

    def logout(self) -> None:
        logout_url = (
            f"{self.oidc['issuer'].rstrip('/')}/oauth/logout?"
            f"{urlencode({'client_id': self.oidc['client_id'], 'post_logout_redirect_uri': self.oidc['post_logout_redirect_uri']})}"
        )
        if not webbrowser.open(logout_url):
            raise RuntimeError("No se pudo abrir el navegador para cerrar sesión.")
