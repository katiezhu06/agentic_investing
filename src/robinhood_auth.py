import base64
import hashlib
import logging
import secrets
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlencode, urlparse

import requests

from config import get_settings, update_env_values
from src.logging_setup import setup_logging


logger = logging.getLogger(__name__)

REGISTER_URL = "https://agent.robinhood.com/oauth/trading/register"
AUTHORIZE_URL = "https://robinhood.com/oauth"
TOKEN_URL = "https://api.robinhood.com/oauth2/token/"
MCP_RESOURCE = "https://agent.robinhood.com/mcp/trading"
SCOPE = "internal"


def _pkce_pair():
    verifier = secrets.token_urlsafe(64)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")
    return verifier, challenge


def _register_client(redirect_uri):
    response = requests.post(
        REGISTER_URL,
        json={
            "client_name": "agentic-investing",
            "redirect_uris": [redirect_uri],
            "grant_types": ["authorization_code", "refresh_token"],
            "response_types": ["code"],
            "token_endpoint_auth_method": "none",
            "application_type": "native",
            "scope": SCOPE,
        },
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        timeout=30,
    )

    if response.status_code >= 400:
        raise RuntimeError(f"Robinhood client registration failed with HTTP {response.status_code}")

    client_id = response.json().get("client_id")

    if not client_id:
        raise RuntimeError("Robinhood client registration returned no client_id")

    return client_id


def _make_callback_server(expected_state):
    result = {"code": None, "error": None}

    class CallbackHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            parsed = urlparse(self.path)
            params = parse_qs(parsed.query)
            state = (params.get("state") or [None])[0]
            code = (params.get("code") or [None])[0]
            error = (params.get("error") or [None])[0]

            if error:
                result["error"] = error
                body = b"Robinhood sign-in failed. You can close this tab."
            elif state != expected_state or not code:
                result["error"] = "invalid_callback"
                body = b"Robinhood sign-in callback was invalid. You can close this tab."
            else:
                result["code"] = code
                body = b"Robinhood sign-in complete. You can close this tab."

            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format, *args):
            return

    server = HTTPServer(("127.0.0.1", 0), CallbackHandler)
    server.timeout = 1
    return server, result


def _wait_for_code(server, result, timeout_seconds=300):
    deadline = time.time() + timeout_seconds

    while time.time() < deadline and result["code"] is None and result["error"] is None:
        server.handle_request()

    if result["error"]:
        raise RuntimeError(f"Robinhood sign-in failed: {result['error']}")

    if not result["code"]:
        raise RuntimeError("Robinhood sign-in timed out")

    return result["code"]


def sign_in():
    setup_logging()
    logger.info("Starting Robinhood MCP sign-in")

    state = secrets.token_urlsafe(24)
    server, result = _make_callback_server(state)
    redirect_uri = f"http://127.0.0.1:{server.server_address[1]}/callback"
    client_id = _register_client(redirect_uri)
    verifier, challenge = _pkce_pair()

    authorize_url = AUTHORIZE_URL + "?" + urlencode(
        {
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": SCOPE,
            "state": state,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "resource": MCP_RESOURCE,
        }
    )

    logger.info("Opening Robinhood sign-in page in the browser")
    threading.Thread(target=webbrowser.open, args=(authorize_url,), daemon=True).start()

    try:
        code = _wait_for_code(server, result)
    finally:
        server.server_close()

    response = requests.post(
        TOKEN_URL,
        data={
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": redirect_uri,
            "client_id": client_id,
            "code_verifier": verifier,
            "resource": MCP_RESOURCE,
        },
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
        },
        timeout=30,
    )

    if response.status_code >= 400:
        raise RuntimeError(f"Robinhood token exchange failed with HTTP {response.status_code}")

    token_body = response.json()
    access_token = token_body.get("access_token")
    refresh_token = token_body.get("refresh_token")
    expires_in = int(token_body.get("expires_in") or 0)

    if not access_token or not refresh_token:
        raise RuntimeError("Robinhood token response did not include access and refresh tokens")

    update_env_values(
        {
            "ROBINHOOD_MCP_URL": get_settings().robinhood_mcp_url,
            "ROBINHOOD_CLIENT_ID": client_id,
            "ROBINHOOD_ACCESS_TOKEN": access_token,
            "ROBINHOOD_REFRESH_TOKEN": refresh_token,
            "ROBINHOOD_TOKEN_EXPIRES_AT": str(int(time.time()) + expires_in),
        }
    )
    logger.info("Saved Robinhood credentials to .env")


if __name__ == "__main__":
    sign_in()
