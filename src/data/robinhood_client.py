import json
import logging
import time

import requests

from config import get_settings, update_env_values


logger = logging.getLogger(__name__)

TOKEN_URL = "https://api.robinhood.com/oauth2/token/"
MCP_RESOURCE = "https://agent.robinhood.com/mcp/trading"
TOKEN_REFRESH_SKEW_SECONDS = 3600


class RobinhoodClient:
    def __init__(self):
        self.settings = get_settings()
        self.session = requests.Session()
        self.session_id = None
        self._request_id = 0
        self._initialized = False

    def _next_id(self):
        self._request_id += 1
        return self._request_id

    def _require_credentials(self):
        settings = get_settings()

        if not settings.robinhood_access_token and not settings.robinhood_refresh_token:
            logger.error("Robinhood credentials are missing from .env")
            raise ValueError(
                "Robinhood credentials are missing. Run python -m src.robinhood_auth "
                "and keep the tokens in .env."
            )

        return settings

    def _token_needs_refresh(self, settings):
        if not settings.robinhood_access_token:
            return True

        if settings.robinhood_token_expires_at is None:
            return False

        return time.time() >= (settings.robinhood_token_expires_at - TOKEN_REFRESH_SKEW_SECONDS)

    def _save_tokens(self, client_id, token_body):
        access_token = token_body.get("access_token")
        refresh_token = token_body.get("refresh_token")
        expires_in = int(token_body.get("expires_in") or 0)

        if not access_token or not refresh_token:
            raise RuntimeError("Robinhood token response did not include access and refresh tokens")

        expires_at = int(time.time()) + expires_in
        update_env_values(
            {
                "ROBINHOOD_CLIENT_ID": client_id or "",
                "ROBINHOOD_ACCESS_TOKEN": access_token,
                "ROBINHOOD_REFRESH_TOKEN": refresh_token,
                "ROBINHOOD_TOKEN_EXPIRES_AT": str(expires_at),
            }
        )
        self.settings = get_settings()
        self._initialized = False
        self.session_id = None

    def refresh_access_token(self):
        settings = self._require_credentials()

        if not settings.robinhood_refresh_token or not settings.robinhood_client_id:
            logger.error("Robinhood refresh token or client id is missing")
            raise ValueError(
                "Robinhood refresh token is missing. Run python -m src.robinhood_auth."
            )

        logger.info("Refreshing Robinhood access token")

        response = self.session.post(
            TOKEN_URL,
            data={
                "grant_type": "refresh_token",
                "refresh_token": settings.robinhood_refresh_token,
                "client_id": settings.robinhood_client_id,
                "resource": MCP_RESOURCE,
            },
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "Accept": "application/json",
            },
            timeout=30,
        )

        if response.status_code >= 400:
            logger.error("Robinhood token refresh failed with HTTP %s", response.status_code)
            raise RuntimeError("Robinhood token refresh failed. Run python -m src.robinhood_auth.")

        self._save_tokens(settings.robinhood_client_id, response.json())
        logger.info("Robinhood access token refreshed")

    def _access_token(self):
        settings = self._require_credentials()

        if self._token_needs_refresh(settings):
            self.refresh_access_token()
            settings = get_settings()

        return settings.robinhood_access_token

    def _headers(self):
        headers = {
            "Authorization": f"Bearer {self._access_token()}",
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }

        if self.session_id:
            headers["Mcp-Session-Id"] = self.session_id

        return headers

    def _parse_response(self, response):
        session_id = response.headers.get("Mcp-Session-Id") or response.headers.get("mcp-session-id")
        if session_id:
            self.session_id = session_id

        content_type = response.headers.get("Content-Type", "")
        text = response.text.strip()

        if not text:
            return None

        if "text/event-stream" in content_type or text.startswith("event:") or text.startswith("data:"):
            payloads = []
            for line in text.splitlines():
                if line.startswith("data:"):
                    payloads.append(line[5:].strip())
            if not payloads:
                raise RuntimeError("Robinhood MCP returned an empty event stream")
            return json.loads(payloads[-1])

        return response.json()

    def _post(self, payload):
        settings = get_settings()
        response = self.session.post(
            settings.robinhood_mcp_url,
            json=payload,
            headers=self._headers(),
            timeout=30,
        )

        if response.status_code == 401:
            logger.info("Robinhood MCP returned 401, refreshing token")
            self.refresh_access_token()
            response = self.session.post(
                settings.robinhood_mcp_url,
                json=payload,
                headers=self._headers(),
                timeout=30,
            )

        if response.status_code >= 400:
            logger.error("Robinhood MCP request failed with HTTP %s", response.status_code)
            raise RuntimeError(f"Robinhood MCP request failed with HTTP {response.status_code}")

        return self._parse_response(response)

    def initialize(self):
        if self._initialized:
            return

        self._require_credentials()
        logger.info("Initializing Robinhood MCP session")
        result = self._post(
            {
                "jsonrpc": "2.0",
                "id": self._next_id(),
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-03-26",
                    "capabilities": {},
                    "clientInfo": {
                        "name": "agentic-investing",
                        "version": "0.1.0",
                    },
                },
            }
        )

        if not result or "error" in result:
            logger.error("Robinhood MCP initialize failed")
            raise RuntimeError("Robinhood MCP initialize failed")

        self._post(
            {
                "jsonrpc": "2.0",
                "method": "notifications/initialized",
            }
        )
        self._initialized = True

    def call_tool(self, name, arguments=None):
        self.initialize()
        logger.info("Calling Robinhood tool %s", name)

        result = self._post(
            {
                "jsonrpc": "2.0",
                "id": self._next_id(),
                "method": "tools/call",
                "params": {
                    "name": name,
                    "arguments": arguments or {},
                },
            }
        )

        if not result or "error" in result:
            logger.error("Robinhood tool %s failed", name)
            raise RuntimeError(f"Robinhood tool {name} failed")

        payload = result.get("result", result)

        if payload.get("isError"):
            logger.error("Robinhood tool %s returned an error", name)
            raise RuntimeError(f"Robinhood tool {name} returned an error")

        if "structuredContent" in payload:
            return payload["structuredContent"]

        content = payload.get("content") or []
        for item in content:
            if item.get("type") == "text" and item.get("text"):
                text = item["text"]
                try:
                    parsed = json.loads(text)
                except json.JSONDecodeError:
                    return {"text": text}
                if isinstance(parsed, dict) and "data" in parsed:
                    return parsed["data"]
                return parsed

        return payload

    def get_watchlists(self):
        data = self.call_tool("get_watchlists")
        watchlists = data.get("watchlists") if isinstance(data, dict) else None

        if watchlists is None:
            logger.error("Robinhood get_watchlists returned an unexpected payload")
            raise RuntimeError("Robinhood get_watchlists returned an unexpected payload")

        return watchlists

    def get_watchlist_items(self, list_id):
        data = self.call_tool("get_watchlist_items", {"list_id": list_id})
        items = data.get("items") if isinstance(data, dict) else None

        if items is None:
            logger.error("Robinhood get_watchlist_items returned an unexpected payload")
            raise RuntimeError("Robinhood get_watchlist_items returned an unexpected payload")

        return items
