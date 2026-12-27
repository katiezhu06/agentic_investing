import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from src.data.robinhood_client import RobinhoodClient, TOKEN_URL


def response(status=200, body=None, session_id=None):
    headers = {"Mcp-Session-Id": session_id} if session_id else {}
    return Mock(status_code=status, headers=headers, text="{}" if body else "",
                **{"json.return_value": body})


INITIALIZED = {"jsonrpc": "2.0", "result": {"protocolVersion": "2025-03-26"}}
WATCHLISTS = {"jsonrpc": "2.0", "result": {"structuredContent": {"watchlists": []}}}


class RobinhoodWatchlistTests(unittest.TestCase):
    def test_invalid_mcp_results_raise_a_broker_error(self):
        client = RobinhoodClient()
        for response_body in (None, ["invalid"], {"result": None}, {"result": "private"}, {"result": []}):
            with self.subTest(response_body=response_body), patch.object(
                client, "_with_token_retry", return_value=response_body
            ):
                with self.assertRaisesRegex(RuntimeError, "Robinhood.*get_accounts") as error:
                    client.get_accounts()
                self.assertNotIn("private", str(error.exception))

    def test_non_string_mcp_text_raises_a_broker_error(self):
        client = RobinhoodClient()
        reply = {"result": {"content": [{"type": "text", "text": {"private": "details"}}]}}
        with patch.object(client, "_with_token_retry", return_value=reply):
            with self.assertRaisesRegex(RuntimeError, "invalid MCP text") as error:
                client.get_accounts()
        self.assertNotIn("private", str(error.exception))

    def test_structured_and_text_results_read_the_same_watchlist(self):
        lists = {"watchlists": [{"id": "example-list"}]}
        items = {"items": [{"object_type": "instrument", "symbol": "AAPL"}]}
        for mode in ("structured", "text", "direct"):
            with self.subTest(mode=mode):
                responses = []
                for data in (lists, items):
                    envelope = {"data": data, "guide": "Example"}
                    if mode == "text":
                        result = {"content": [{"type": "text", "text": json.dumps(envelope)}]}
                    else:
                        result = {"structuredContent": data if mode == "direct" else envelope}
                    responses.append({"jsonrpc": "2.0", "result": result})

                client = RobinhoodClient()
                with patch.object(client, "_with_token_retry", side_effect=responses):
                    watchlist = client.get_watchlists()[0]
                    self.assertEqual(client.get_watchlist_items(watchlist["id"]), items["items"])

    def test_unexpected_structure_still_fails(self):
        client = RobinhoodClient()
        reply = {"result": {"structuredContent": {"data": {"other": []}}}}
        with patch.object(client, "_with_token_retry", return_value=reply):
            with self.assertLogs("src.data.robinhood_client", level="ERROR"):
                with self.assertRaisesRegex(RuntimeError, "unexpected payload"):
                    client.get_watchlists()


class RobinhoodRefreshTests(unittest.TestCase):
    def setUp(self):
        self.settings = SimpleNamespace(
            robinhood_mcp_url="https://example.test/mcp",
            robinhood_client_id="test-client",
            robinhood_access_token="old-access",
            robinhood_refresh_token="old-refresh",
            robinhood_token_expires_at=4600,
        )
        self.env_update = self.enterContext(patch(
            "src.data.robinhood_client.update_env_values", side_effect=self.update_settings
        ))
        self.enterContext(patch("src.data.robinhood_client.get_settings", return_value=self.settings))
        self.enterContext(patch("src.data.robinhood_client.time", Mock(time=Mock(return_value=1000))))
        self.session = self.enterContext(patch("src.data.robinhood_client.requests.Session")).return_value
        self.client = RobinhoodClient()

    def update_settings(self, updates):
        self.settings.robinhood_access_token = updates["ROBINHOOD_ACCESS_TOKEN"]
        self.settings.robinhood_refresh_token = updates["ROBINHOOD_REFRESH_TOKEN"]
        expires_at = updates["ROBINHOOD_TOKEN_EXPIRES_AT"]
        self.settings.robinhood_token_expires_at = int(expires_at) if expires_at else None

    def requests_made(self):
        requests = []
        for call in self.session.post.call_args_list:
            if call.args[0] == TOKEN_URL:
                requests.append(("refresh", call.kwargs["data"]["refresh_token"], None))
            else:
                headers = call.kwargs["headers"]
                requests.append((
                    call.kwargs["json"]["method"],
                    headers["Authorization"],
                    headers.get("Mcp-Session-Id"),
                ))
        return requests

    def test_401_refreshes_and_reinitializes_before_retry(self):
        self.session.post.side_effect = [
            response(body=INITIALIZED, session_id="old-session"),
            response(202),
            response(401),
            response(body={"access_token": "new-access", "expires_in": 3600}),
            response(body=INITIALIZED, session_id="new-session"),
            response(202),
            response(body=WATCHLISTS),
            response(body=WATCHLISTS),
        ]

        self.assertEqual(self.client.get_watchlists(), [])
        self.assertEqual(self.client.get_watchlists(), [])
        self.assertEqual(self.requests_made(), [
            ("initialize", "Bearer old-access", None),
            ("notifications/initialized", "Bearer old-access", "old-session"),
            ("tools/call", "Bearer old-access", "old-session"),
            ("refresh", "old-refresh", None),
            ("initialize", "Bearer new-access", None),
            ("notifications/initialized", "Bearer new-access", "new-session"),
            ("tools/call", "Bearer new-access", "new-session"),
            ("tools/call", "Bearer new-access", "new-session"),
        ])
        self.assertEqual(self.settings.robinhood_refresh_token, "old-refresh")
        self.env_update.assert_called_once()

    def test_proactive_refresh_reinitializes_an_existing_session(self):
        self.session.post.side_effect = [
            response(body=INITIALIZED, session_id="old-session"),
            response(202),
            response(body={
                "access_token": "new-access",
                "refresh_token": "new-refresh",
            }),
            response(body=INITIALIZED, session_id="new-session"),
            response(202),
            response(body=WATCHLISTS),
        ]
        self.client.initialize()
        self.settings.robinhood_token_expires_at = 1001

        self.assertEqual(self.client.get_watchlists(), [])
        self.assertEqual(self.requests_made()[2:], [
            ("refresh", "old-refresh", None),
            ("initialize", "Bearer new-access", None),
            ("notifications/initialized", "Bearer new-access", "new-session"),
            ("tools/call", "Bearer new-access", "new-session"),
        ])
        self.assertEqual(self.settings.robinhood_refresh_token, "new-refresh")
        self.assertIsNone(self.settings.robinhood_token_expires_at)

    def test_second_401_stops_after_one_retry(self):
        self.session.post.side_effect = [
            response(401),
            response(body={"access_token": "new-access", "expires_in": 3600}),
            response(401),
        ]

        with self.assertRaisesRegex(RuntimeError, "HTTP 401"):
            self.client.get_watchlists()

        self.assertEqual([method for method, *_ in self.requests_made()], [
            "initialize", "refresh", "initialize",
        ])
