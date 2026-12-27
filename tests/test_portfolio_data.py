import unittest
from decimal import Decimal
from io import StringIO
from json import JSONDecodeError
from types import SimpleNamespace
from unittest.mock import call, patch

from requests import Timeout

from src.data.portfolio_data import load_portfolio, main
from src.data.robinhood_client import RobinhoodClient


class PortfolioReadTests(unittest.TestCase):
    def setUp(self):
        self.settings = SimpleNamespace(
            dry_run=True, live_trading=False, robinhood_account_number="selected"
        )
        self.enterContext(patch("src.data.portfolio_data.get_settings", return_value=self.settings))
        self.client = RobinhoodClient()
        self.enterContext(patch("src.data.portfolio_data.RobinhoodClient", return_value=self.client))
        self.tool = self.enterContext(patch.object(self.client, "call_tool"))
        self.accounts = {"accounts": [{"account_number": "other"}, {"account_number": "selected"}]}
        self.summary = {
            "cash": "40.70", "total_value": "120.15", "currency": "USD",
            "buying_power": {"buying_power": "65.80", "display_currency": "USD"},
        }

    def test_read_only_calls_paginate_and_join_quotes_by_symbol(self):
        self.tool.side_effect = [
            self.accounts, self.summary,
            {"positions": [{"symbol": "MSFT", "quantity": "0.125", "average_buy_price": "80.19"}],
             "next": "page-2"},
            {"positions": [{"symbol": "AAPL", "quantity": "1.25"},
                           {"symbol": "EMPTY", "quantity": "0"}], "next": None},
            {"results": [{"symbol": "AAPL", "quote": {"last_trade_price": "50.00"}},
                         {"symbol": "MSFT", "quote": {"last_trade_price": "120.10"}}]},
        ]
        result = load_portfolio()
        self.assertEqual(self.tool.call_args_list, [
            call("get_accounts"),
            call("get_portfolio", {"account_number": "selected"}),
            call("get_equity_positions", {"account_number": "selected", "nonzero": True}),
            call("get_equity_positions", {"account_number": "selected", "nonzero": True, "cursor": "page-2"}),
            call("get_equity_quotes", {"symbols": ["MSFT", "AAPL"]}),
        ])
        self.assertEqual(result["cash"], Decimal("40.70"))
        self.assertEqual(result["buying_power"], Decimal("65.80"))
        self.assertNotIn("selected", str(result))
        first, second = result["positions"]
        self.assertEqual(first["market_value"], Decimal("15.0125"))
        self.assertEqual(first["average_cost"], Decimal("80.19"))
        self.assertEqual(second["market_value"], Decimal("62.50"))
        self.assertIsNone(second["average_cost"])

    def test_quote_timeout_preserves_holdings_and_balances_in_cli(self):
        self.tool.side_effect = [
            self.accounts, self.summary,
            {"positions": [{"symbol": "MSFT", "quantity": "2", "average_buy_price": "80.19"}]},
            Timeout("private connection details"),
        ]
        with (
            patch("sys.stdout", new_callable=StringIO) as output,
            patch("sys.stderr", new_callable=StringIO) as errors,
        ):
            main(["--details"])
        self.assertIn("Cash: 40.70 USD", output.getvalue())
        self.assertIn("Buying power: 65.80 USD", output.getvalue())
        self.assertIn("MSFT  2  80.19  N/A  N/A", output.getvalue())
        self.assertIn("quote request failed", errors.getvalue())
        self.assertNotIn("private connection details", errors.getvalue())

    def test_null_account_result_prints_a_clean_cli_error(self):
        client = RobinhoodClient()
        with (
            patch("src.data.portfolio_data.RobinhoodClient", return_value=client),
            patch.object(client, "_with_token_retry", return_value={"result": None}),
            patch("sys.stderr", new_callable=StringIO) as errors,
            self.assertRaises(SystemExit) as exit_status,
        ):
            main([])
        self.assertEqual(exit_status.exception.code, 1)
        self.assertIn("Robinhood tool get_accounts returned an invalid MCP result", errors.getvalue())

    def test_unconfigured_or_unsafe_mode_makes_no_requests(self):
        for account, dry, live in [(None, True, False), ("selected", False, False), ("selected", False, True)]:
            with self.subTest(account=account, dry=dry, live=live):
                self.settings.robinhood_account_number = account
                self.settings.dry_run = dry
                self.settings.live_trading = live
                with self.assertRaises(ValueError):
                    load_portfolio()
                self.tool.assert_not_called()

    def test_unknown_account_stops_before_fetching_balances(self):
        self.tool.return_value = {"accounts": [{"account_number": "other"}]}
        with self.assertRaisesRegex(ValueError, "not found"):
            load_portfolio()
        self.tool.assert_called_once_with("get_accounts")

    def test_empty_positions_and_null_buying_power(self):
        self.tool.side_effect = [self.accounts, {**self.summary, "buying_power": None}, {"positions": None}]
        result = load_portfolio()
        self.assertEqual(result["positions"], [])
        self.assertIsNone(result["buying_power"])
        self.assertEqual(self.tool.call_count, 3)

    def test_missing_quote_is_unavailable_and_default_output_is_private(self):
        self.tool.side_effect = [
            self.accounts, self.summary, {"positions": [{"symbol": "AAPL", "quantity": "2"}]},
            {"results": None, "not_found": ["AAPL"]},
        ]
        with patch("sys.stdout", new_callable=StringIO) as output:
            main([])
        self.assertEqual(output.getvalue().strip(), "Equity positions: 1. Missing quotes: 1.")

    def test_bad_quote_price_preserves_holdings_and_other_prices(self):
        self.tool.side_effect = [
            self.accounts, self.summary,
            {"positions": [{"symbol": "AAPL", "quantity": "2"}, {"symbol": "MSFT", "quantity": "1"}]},
            {"results": [
                {"symbol": "AAPL", "quote": {"last_trade_price": "not a price"}},
                {"symbol": "MSFT", "quote": {"last_trade_price": "42"}},
            ]},
        ]
        with self.assertLogs("src.data.portfolio_data", level="WARNING") as logs:
            result = load_portfolio()
        self.assertEqual(result["cash"], Decimal("40.70"))
        first, second = result["positions"]
        self.assertIsNone(first["last_trade_price"])
        self.assertIsNone(first["market_value"])
        self.assertEqual(second["market_value"], Decimal("42"))
        self.assertIn("invalid price", logs.output[0])

    def test_incomplete_or_nonfinite_data_fails(self):
        for invalid in ({"total_value": "0"}, {**self.summary, "cash": "NaN"}):
            with self.subTest(invalid=invalid):
                self.tool.side_effect = [self.accounts, invalid]
                with self.assertRaises((RuntimeError, ValueError)):
                    load_portfolio()

    def test_repeated_cursor_cannot_loop_or_return_partial_holdings(self):
        page = {"positions": [], "next": "same-cursor"}
        self.tool.side_effect = [self.accounts, self.summary, page, page]
        with self.assertRaisesRegex(RuntimeError, "cursor"):
            load_portfolio()

    def test_failed_quote_batch_preserves_other_batches(self):
        symbols = [f"TEST{i}" for i in range(41)]
        for failed_batch in (
            RuntimeError("private broker details"),
            JSONDecodeError("invalid JSON", "private broker details", 0),
            {"results": [{"symbol": symbols[20], "quote": {"symbol": "UNEXPECTED"}}]},
        ):
            with self.subTest(failed_batch=failed_batch):
                self.tool.reset_mock()
                self.tool.side_effect = [
                    {"results": [{"symbol": symbols[0], "quote": {"last_trade_price": "15"}}]},
                    failed_batch,
                    {"results": [{"symbol": symbols[-1], "quote": {"last_trade_price": "42"}}]},
                ]
                with self.assertLogs("src.data.robinhood_client", level="WARNING") as logs:
                    quotes = self.client.get_equity_quotes(symbols)
                self.assertEqual(quotes, {
                    symbols[0]: {"last_trade_price": "15"},
                    symbols[-1]: {"last_trade_price": "42"},
                })
                self.assertNotIn("private broker details", str(logs.output))
                self.assertEqual(self.tool.call_count, 3)

    def test_quote_batches_cover_every_symbol(self):
        symbols = [f"TEST{i}" for i in range(21)]
        self.tool.return_value = {"results": []}
        self.client.get_equity_quotes(symbols)
        self.assertEqual(self.tool.call_args_list, [
            call("get_equity_quotes", {"symbols": symbols[:20]}),
            call("get_equity_quotes", {"symbols": symbols[20:]}),
        ])
