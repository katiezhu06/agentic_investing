import json
import logging
import time

import requests

from config import get_settings, update_env_values


logger = logging.getLogger(__name__)

TOKEN_URL = "https://api.robinhood.com/oauth2/token/"
MCP_RESOURCE = "https://agent.robinhood.com/mcp/trading"
TOKEN_REFRESH_SKEW_SECONDS = 60


class _McpUnauthorizedError(RuntimeError):
    """The MCP server rejected the current access token."""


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

    def _save_tokens(self, settings, token_body):
        access_token = token_body.get("access_token")
        # OAuth refresh responses may omit a replacement refresh token.
        refresh_token = token_body.get("refresh_token") or settings.robinhood_refresh_token
        expires_in = token_body.get("expires_in")

        if not access_token:
            raise RuntimeError("Robinhood token response did not include an access token")

        expires_at = "" if expires_in is None else str(int(time.time()) + int(expires_in))
        update_env_values(
            {
                "ROBINHOOD_CLIENT_ID": settings.robinhood_client_id,
                "ROBINHOOD_ACCESS_TOKEN": access_token,
                "ROBINHOOD_REFRESH_TOKEN": refresh_token,
                "ROBINHOOD_TOKEN_EXPIRES_AT": expires_at,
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

        self._save_tokens(settings, response.json())
        logger.info("Robinhood access token refreshed")

    def _access_token(self):
        settings = self._require_credentials()

        if self._token_needs_refresh(settings):
            self.refresh_access_token()
            settings = get_settings()

        return settings.robinhood_access_token

    def _headers(self, access_token):
        headers = {
            "Authorization": f"Bearer {access_token}",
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

    def _post(self, payload, access_token):
        settings = get_settings()
        response = self.session.post(
            settings.robinhood_mcp_url,
            json=payload,
            headers=self._headers(access_token),
            timeout=30,
        )

        if response.status_code == 401:
            raise _McpUnauthorizedError("Robinhood MCP request failed with HTTP 401")

        if response.status_code >= 400:
            logger.error("Robinhood MCP request failed with HTTP %s", response.status_code)
            raise RuntimeError(f"Robinhood MCP request failed with HTTP {response.status_code}")

        return self._parse_response(response)

    def _with_token_retry(self, request):
        access_token = self._access_token()
        try:
            return request(access_token)
        except _McpUnauthorizedError:
            logger.info("Robinhood MCP returned 401, refreshing token and reconnecting")
            self.refresh_access_token()
            return request(self._require_credentials().robinhood_access_token)

    def initialize(self):
        self._with_token_retry(self._initialize)

    def _initialize(self, access_token):
        if self._initialized:
            return

        self.session_id = None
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
            },
            access_token,
        )

        if not result or "error" in result:
            logger.error("Robinhood MCP initialize failed")
            raise RuntimeError("Robinhood MCP initialize failed")

        self._post(
            {
                "jsonrpc": "2.0",
                "method": "notifications/initialized",
            },
            access_token,
        )
        self._initialized = True

    def call_tool(self, name, arguments=None):
        def request(access_token):
            self._initialize(access_token)
            logger.info("Calling Robinhood tool %s", name)
            return self._post(
                {
                    "jsonrpc": "2.0",
                    "id": self._next_id(),
                    "method": "tools/call",
                    "params": {
                        "name": name,
                        "arguments": arguments or {},
                    },
                },
                access_token,
            )

        result = self._with_token_retry(request)

        if not isinstance(result, dict) or not result or "error" in result:
            logger.error("Robinhood tool %s failed", name)
            raise RuntimeError(f"Robinhood tool {name} failed")

        payload = result.get("result", result)
        if not isinstance(payload, dict):
            raise RuntimeError(f"Robinhood tool {name} returned an invalid MCP result")

        if payload.get("isError"):
            logger.error("Robinhood tool %s returned an error", name)
            raise RuntimeError(f"Robinhood tool {name} returned an error")

        payload = self._tool_content(payload)
        if isinstance(payload, dict) and "data" in payload:
            return payload["data"]
        return payload

    @staticmethod
    def _tool_content(payload):
        """Read the same Robinhood response envelope from either MCP format."""
        if payload.get("structuredContent") is not None:
            return payload["structuredContent"]

        content = payload.get("content") or []
        if not isinstance(content, list):
            raise RuntimeError("Robinhood returned invalid MCP content")
        for item in content:
            if not isinstance(item, dict):
                raise RuntimeError("Robinhood returned an invalid MCP content item")
            if item.get("type") != "text":
                continue
            text = item.get("text")
            if not isinstance(text, str):
                raise RuntimeError("Robinhood returned invalid MCP text")
            if text:
                try:
                    return json.loads(text)
                except json.JSONDecodeError:
                    return {"text": text}
        return payload

    def get_accounts(self):
        data = self.call_tool("get_accounts")
        if not isinstance(data, dict) or not isinstance(data.get("accounts"), list):
            raise RuntimeError("Robinhood returned an invalid account list")
        return data["accounts"]

    def get_portfolio(self, account_number):
        data = self.call_tool("get_portfolio", {"account_number": account_number})
        if not isinstance(data, dict) or "cash" not in data or "total_value" not in data:
            raise RuntimeError("Robinhood returned an invalid portfolio summary")
        return data

    def get_equity_positions(self, account_number):
        arguments = {"account_number": account_number, "nonzero": True}
        positions = []
        seen = set()
        while True:
            page = self.call_tool("get_equity_positions", arguments)
            if not isinstance(page, dict) or "positions" not in page:
                raise RuntimeError("Robinhood returned an invalid positions page")
            rows = page["positions"]
            if rows is not None and not isinstance(rows, list):
                raise RuntimeError("Robinhood returned invalid positions")
            positions.extend(rows or [])
            cursor = page.get("next")
            if cursor is None or cursor == "":
                return positions
            if not isinstance(cursor, str) or cursor in seen:
                raise RuntimeError("Robinhood returned an invalid or repeated positions cursor")
            seen.add(cursor)
            arguments = {**arguments, "cursor": cursor}

    def get_equity_quotes(self, symbols):
        quotes = {}
        for start in range(0, len(symbols), 20):
            batch = symbols[start:start + 20]
            try:
                data = self.call_tool("get_equity_quotes", {"symbols": batch})
                quotes.update(self._parse_quote_batch(data, batch))
            except (requests.RequestException, RuntimeError, json.JSONDecodeError):
                # Quotes are optional. Keep other batches and never log request details.
                logger.warning("Robinhood quote request failed for %d symbols", len(batch))
        return quotes

    @staticmethod
    def _parse_quote_batch(data, symbols):
        if not isinstance(data, dict) or "results" not in data:
            raise RuntimeError("Robinhood returned an invalid quote response")
        rows = data["results"]
        if rows is not None and not isinstance(rows, list):
            raise RuntimeError("Robinhood returned invalid quotes")

        quotes = {}
        for row in rows or []:
            if not isinstance(row, dict) or row.get("symbol") not in symbols:
                raise RuntimeError("Robinhood returned an unexpected quote symbol")
            symbol = row["symbol"]
            quote = row.get("quote")
            if quote is not None and not isinstance(quote, dict):
                raise RuntimeError("Robinhood returned an invalid stock quote")
            if quote and quote.get("symbol", symbol) != symbol:
                raise RuntimeError("Robinhood returned a mismatched quote")
            quotes[symbol] = quote or {}
        return quotes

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
