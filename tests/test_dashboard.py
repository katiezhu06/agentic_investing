import unittest
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from src import dashboard, portfolio_snapshots, scheduler
from src.storage import list_portfolio_snapshots, save_portfolio_snapshot


def instant(value):
    return datetime.fromisoformat(value)


def score(symbol, total, maximum=60, partial=False):
    return {
        "symbol": symbol,
        "total_score": total,
        "max_score": maximum,
        "partial": partial,
        "fundamental": {"fundamental_score": 23, "details": {"ROE": 8}},
        "technical": {"technical_score": 15, "details": {}},
        "market": {"market_score": 10},
        "news": None,
    }


class MidpointSnapshotTests(unittest.TestCase):
    def setUp(self):
        data_dir = Path(self.enterContext(TemporaryDirectory()))
        self.settings = SimpleNamespace(
            data_dir=data_dir, robinhood_account_number="example-account", dry_run=True, live_trading=False
        )
        self.enterContext(patch("config._SETTINGS", self.settings))

    def test_midpoint_tracks_dst_and_early_closes(self):
        for value, expected in (
            ("2026-07-06T16:45:00+00:00", "2026-07-06T16:45:00+00:00"),
            ("2026-11-27T16:15:00+00:00", "2026-11-27T16:15:00+00:00"),
            ("2026-12-28T17:45:00+00:00", "2026-12-28T17:45:00+00:00"),
        ):
            with self.subTest(value=value):
                self.assertEqual(portfolio_snapshots.session_midpoint(instant(value)), instant(expected))
        self.assertIsNone(portfolio_snapshots.session_midpoint(instant("2026-12-25T18:00:00+00:00")))
        self.assertIsNone(portfolio_snapshots.session_midpoint(instant("2026-12-26T18:00:00+00:00")))

    def test_capture_is_once_per_window_and_does_not_backfill(self):
        with patch(
            "src.portfolio_snapshots.load_portfolio_summary",
            return_value={"currency": "USD", "total_value": Decimal("100.01")},
        ) as account:
            for value in ("2026-12-25T17:45:00+00:00", "2026-12-28T17:44:00+00:00",
                          "2026-12-28T18:00:00+00:00"):
                self.assertFalse(portfolio_snapshots.capture_due_snapshot(now=instant(value)))
            self.assertTrue(portfolio_snapshots.capture_due_snapshot(now=instant("2026-12-28T17:45:00+00:00")))
            self.assertFalse(portfolio_snapshots.capture_due_snapshot(now=instant("2026-12-28T17:46:00+00:00")))
            account.assert_called_once_with()
        self.assertEqual(len(list_portfolio_snapshots()), 1)

    def test_history_is_specific_to_account_and_does_not_expose_account_id(self):
        for account, value in (("example-account", "900.01"), ("other-account", "1234.56")):
            save_portfolio_snapshot({
                "account": account, "session_date": "2026-12-28", "total_value": value, "currency": "USD"
            })
        [point] = portfolio_snapshots.snapshot_history("example-account")
        self.assertEqual(point["total_value"], "900.01")
        self.assertNotIn("account", point)
        self.assertEqual(portfolio_snapshots.snapshot_history(None), [])

    def test_opt_in_capture_does_not_block_analysis_and_check_does_not_capture(self):
        with (
            patch("src.scheduler.setup_logging"),
            patch("src.scheduler.capture_due_snapshot", side_effect=RuntimeError("test")) as capture,
            patch("src.scheduler.run_scheduled", return_value={"status": "success"}) as run,
        ):
            self.assertEqual(scheduler.main(["--portfolio-snapshot"]), 1)
            self.assertEqual(scheduler.main(["--portfolio-snapshot", "--check"]), 0)
            capture.assert_called_once_with()
            self.assertEqual(run.call_count, 2)


class DashboardTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch("src.dashboard.get_settings", return_value=SimpleNamespace(
            robinhood_account_number="example-account", dry_run=True, live_trading=False
        )))
        self.enterContext(patch("src.dashboard.snapshot_history", return_value=[]))
        self.client = self.enterContext(patch("src.dashboard.RobinhoodClient")).return_value
        self.watchlist = self.enterContext(patch("src.dashboard.get_watchlist_entries", return_value=[
            {"symbol": "AAPL", "name": "Apple"}, {"symbol": "MSFT", "name": "Microsoft"}
        ]))
        self.holdings = self.enterContext(patch("src.dashboard.load_portfolio", return_value={
            "total_value": Decimal("100.01"), "currency": "USD",
            "positions": [
                {"symbol": "AAPL", "quantity": Decimal("0.25")},
                {"symbol": "AAPL", "quantity": Decimal("0.5")},
                {"symbol": "NVDA", "quantity": Decimal("2"), "name": "Nvidia"},
            ],
        }))

    def test_dashboard_unions_holdings_and_watchlist_and_keeps_fractional_shares(self):
        self.client.get_equity_quotes.return_value = {
            "AAPL": {"last_trade_price": "125.05", "updated_at": "2026-12-28T17:40:00Z"},
            "NVDA": {"last_trade_price": "bad price"},
        }
        data = dashboard.dashboard_data()
        self.assertEqual(data["portfolio"], {"total_value": "100.01", "currency": "USD"})
        self.assertEqual([row["symbol"] for row in data["rows"]], ["AAPL", "MSFT", "NVDA"])
        self.assertEqual([row["shares"] for row in data["rows"]], ["0.75", "0", "2"])
        first = data["rows"][0]
        self.assertEqual(first["quote_time"], "2026-12-28T17:40:00+00:00")
        self.assertEqual(first["price"], "125.05")
        self.assertEqual(data["rows"][2]["name"], "Nvidia")
        self.assertIsNone(data["rows"][2]["price"])
        self.client.get_equity_quotes.assert_called_once_with(["AAPL", "MSFT", "NVDA"])

    def test_holdings_coverage_uses_todays_run_and_current_membership(self):
        run = {"status": "success", "watchlist": ["AAPL", "MSFT"], "scores": [score("AAPL", 48)]}
        self.client.get_equity_quotes.return_value = {}
        with patch("src.dashboard._latest_run_on", return_value=run):
            data = dashboard.dashboard_data()
        self.assertEqual(data["analysis_status"], "success")
        self.assertEqual(
            [(r["held"], r["watched"], r["in_run"], r["scored"]) for r in data["rows"]],
            [(True, True, True, True), (False, True, True, False), (True, False, False, False)],
        )

    def test_unavailable_watchlist_is_unknown_for_held_symbols(self):
        self.watchlist.side_effect = RuntimeError("test")
        self.client.get_equity_quotes.return_value = {}
        with patch("src.dashboard.list_runs", return_value=[]):
            data = dashboard.dashboard_data()
        self.assertIsNone(data["analysis_status"])
        self.assertTrue(all(row["held"] and row["watched"] is None for row in data["rows"]))

    def test_unavailable_holdings_are_not_represented_as_zero(self):
        self.holdings.side_effect = RuntimeError("private error details")
        self.client.get_equity_quotes.return_value = {}
        data = dashboard.dashboard_data()
        self.assertIsNone(data["portfolio"])
        self.assertEqual([row["shares"] for row in data["rows"]], [None, None])
        self.assertNotIn("private error details", str(data))


class AnalysisAndHistoryTests(unittest.TestCase):
    def setUp(self):
        self.now = instant("2026-12-29T02:00:00+00:00")  # Still December 28 in New York.
        self.runs = [
            {"id": 1, "started_at": "2026-12-10T18:00:00+00:00", "status": "success",
             "scores": [score("AAPL", 48)]},
            {"id": 2, "started_at": "2026-12-24T16:00:00+00:00", "status": "failed",
             "watchlist": ["AAPL"], "error": "Provider unavailable"},
            {"id": 3, "started_at": "2026-12-29T01:00:00+00:00", "status": "success",
             "scores": [score("MSFT", 48)], "market_snapshot": {"market_score": 10}},
        ]
        self.enterContext(patch("src.dashboard.list_runs", return_value=self.runs))

    def test_history_filters_and_record_details(self):
        self.assertEqual([run["id"] for run in dashboard.operation_history(7, "", now=self.now)["runs"]], [3, 2])
        self.assertEqual(
            [run["id"] for run in dashboard.operation_history(30, "aapl", now=self.now)["runs"]], [2, 1]
        )
        self.assertEqual(
            [run["id"] for run in dashboard.operation_history(7, "2026-12-28", now=self.now)["runs"]], [3]
        )
        self.assertEqual(dashboard.operation_detail(2)["error"], "Provider unavailable")
        self.assertIsNone(dashboard.operation_detail(9))

    def test_today_does_not_carry_forward_an_old_run(self):
        result = dashboard.today_analysis(now=self.now)
        self.assertEqual(result["session_date"], "2026-12-28")
        [saved_score] = result["run"]["scores"]
        self.assertEqual(saved_score["suggestion"]["label"], "Buy")
        self.assertIn("Fundamental 23/30", saved_score["summary"])
        self.assertEqual(saved_score["fundamental"]["details"], {"ROE": 8})
        self.assertIsNone(dashboard.today_analysis(now=instant("2026-12-29T18:00:00+00:00"))["run"])

    def test_changes_use_the_previous_valid_run_for_each_symbol_and_exclude_news(self):
        self.runs[0]["scores"].append(score("MSFT", 48))
        self.runs[1]["scores"] = [score("MSFT", 48)]  # Failed runs cannot be baselines.
        prior = dict(score("MSFT", 55, 80), technical={"technical_score": 12}, news={"news_score": 10})
        self.runs.insert(2, {"id": 3, "started_at": "2026-12-28T14:00:00+00:00", "status": "success",
                             "scores": [prior]})
        self.runs[-1].update(id=4, scores=[score("MSFT", 48), score("AAPL", 48), score("NEW", 48)])
        current = dashboard.today_analysis(now=self.now)["run"]
        rows = {row["symbol"]: row["comparison"] for row in current["scores"]}
        self.assertEqual(rows["MSFT"], {
            "run_id": 3, "session_date": "2026-12-28", "base_score": 45, "change": 3,
            "components": {"fundamental": 0, "technical": 3, "market": 0},
        })
        self.assertEqual(rows["AAPL"]["run_id"], 1)
        self.assertEqual(rows["AAPL"]["change"], 0)
        self.assertIsNone(rows["NEW"])
        [past] = dashboard.operation_detail(3)["scores"]
        self.assertEqual(past["comparison"]["run_id"], 1)
        self.assertEqual(past["comparison"]["change"], -3)
        self.assertIsNone(dashboard.operation_detail(1)["scores"][0]["comparison"])

    def test_changes_ignore_incomplete_mismatched_and_future_scores(self):
        self.runs[0]["scores"] = [score("MSFT", 48)]
        self.runs[1].update(status="success", scores=[
            dict(score("MSFT", 38, 50, True), market=None), score("AAPL", 55),
        ])
        self.runs[-1]["scores"] = [
            dict(score("MSFT", 48), technical={"technical_score": 17}, market={"market_score": 8}),
            score("AAPL", 48), dict(score("PART", 38, 50, True), market=None),
        ]
        self.runs[0]["scores"].append(score("PART", 48))
        self.runs.append({"id": 4, "started_at": "2026-12-30T19:00:00+00:00", "status": "success",
                          "scores": [score("AAPL", 48)]})
        changes = {row["symbol"]: row["comparison"] for row in dashboard.operation_detail(3)["scores"]}
        self.assertIsNone(changes["AAPL"])
        self.assertIsNone(changes["PART"])
        self.assertEqual(changes["MSFT"]["run_id"], 1)
        self.assertEqual(changes["MSFT"]["components"], {"fundamental": 0, "technical": 2, "market": -2})

    def test_news_does_not_change_base_ranking_or_label(self):
        run = self.runs[-1]
        run["scores"] = [
            dict(score("B", 67, 80), market={"market_score": 9}, news={"news_score": 20}),
            dict(score("C", 48, 60, True), market={"market_score": 10}, news={"news_score": None}),
            dict(score("A", 58, 80), news={"news_score": 10}),
            score("D", 50, 50, True),
        ]
        run["skipped"] = {"E": "No price history"}
        run["watchlist"] = ["E"]
        view = dashboard.operation_detail(run["id"])
        self.assertEqual(view["skipped"], run["skipped"])
        self.assertEqual([(r["symbol"], r["base_score"], r["suggestion"]["label"]) for r in view["scores"]],
                         [("A", 48, "Buy"), ("C", 48, "Buy"), ("B", 47, "Hold"), ("D", None, "Insufficient data")])
        self.assertEqual(dashboard.operation_detail(1)["skipped"], {})

    def test_summary_explains_largest_absolute_gap_without_news(self):
        item = dict(score("TEST", 58, 80), market={"market_score": 10}, news={"news_score": 10})
        summary = dashboard.score_view(item)["summary"]
        self.assertIn("Fundamental 23/30, Technical 15/20, Market 10/10", summary)
        self.assertIn("fundamental (7 points)", summary)
        self.assertNotIn("news", summary)
        item["technical"]["technical_score"] = 13
        item["total_score"] = 56
        self.assertIn("fundamental and technical (7 points)", dashboard.score_view(item)["summary"])

    def test_summary_handles_missing_components_and_perfect_scores(self):
        self.assertIn("Market unavailable", dashboard.score_view(dict(score("TEST", 38, 50, True), market=None))["summary"])
        self.assertNotIn("largest gap", dashboard.score_view({})["summary"])
        perfect = {"total_score": 60, "max_score": 60, "fundamental": {"fundamental_score": 30}, "technical": {"technical_score": 20},
                   "market": {"market_score": 10}}
        self.assertIn("full points", dashboard.score_view(perfect)["summary"])
        self.assertIn("Market 0/10", dashboard.score_view(dict(perfect, total_score=50, market={"market_score": 0}))["summary"])

    def test_missing_market_and_conflicting_totals_never_receive_a_recommendation(self):
        run = self.runs[-1]
        run["scores"] = [
            dict(score("MISSING", 50), market=None),
            score("CONFLICT", 50),
            score("VALID", 48),
        ]
        valid, conflict, missing = dashboard.operation_detail(run["id"])["scores"]
        self.assertEqual((valid["symbol"], valid["base_score"], valid["suggestion"]["label"]), ("VALID", 48, "Buy"))
        self.assertIn("Market 10/10", valid["summary"])
        for row, reason in [(missing, "Market unavailable"), (conflict, "does not match")]:
            self.assertIsNone(row["base_score"])
            self.assertEqual(row["suggestion"]["label"], "Insufficient data")
            self.assertIn(reason, row["summary"])
            self.assertIn(row["suggestion"]["reason"], row["summary"])

    def test_reject_invalid_points_and_inconsistent_news(self):
        for changes in (
            {"technical": {"technical_score": True}},
            {"fundamental": {"fundamental_score": 31}},
            {"market": {"market_score": float("nan")}},
            {"market": "bad"},
            {"news": {"news_score": 10}},
            {"max_score": 80, "total_score": 58},
            {"max_score": 80, "total_score": 59, "news": {"news_score": 10}},
            {"total_score": None},
        ):
            with self.subTest(changes=changes):
                result = dashboard.score_view(dict(score("TEST", 48), **changes))
                self.assertIsNone(result["base_score"])
                self.assertEqual(result["suggestion"]["label"], "Insufficient data")

    def test_suggestion_thresholds(self):
        for total, label in ((48, "Buy"), (47, "Hold"), (24, "Hold"), (23, "Sell")):
            with self.subTest(total=total):
                item = score("TEST", total)
                item["fundamental"]["fundamental_score"] = total // 2
                item["technical"]["technical_score"] = total - total // 2 - 10
                self.assertEqual(dashboard.score_view(item)["suggestion"]["label"], label)
