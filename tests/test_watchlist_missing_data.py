import unittest
from datetime import date, datetime
from io import StringIO
from unittest.mock import Mock, patch

import pandas as pd

from src.analysis.market_analysis import _expected_benchmark_session, load_shared_market_score
from src.main import run_watchlist


BENCHMARK_SESSION = date(2024, 2, 5)


def make_history(num_bars, include_volume=True):
    """Build a small Close/Volume price history for offline tests."""

    dates = pd.date_range(end=BENCHMARK_SESSION, periods=num_bars, freq="B")
    data = {
        "Close": [100.0 + index for index in range(num_bars)],
    }

    if include_volume:
        data["Volume"] = [1_000_000] * num_bars

    return pd.DataFrame(data, index=dates)


FAKE_STOCK_INFO = {
    "company": "Test Co",
    "sector": "Technology",
    "current_price": 120.0,
    "market_cap": 1_000_000,
    "pe_ratio": 20.0,
    "eps": 6.0,
    "volume": 1_000_000,
    "average_volume": 1_000_000,
    "52_week_high": 130.0,
    "52_week_low": 90.0,
    "return_on_equity": 0.20,
    "profit_margins": 0.18,
}


def run_with_mocks(watchlist, fake_price_history):
    stdout = StringIO()
    ticker_mock = Mock(side_effect=fake_price_history)
    benchmark_mock = Mock(side_effect=fake_price_history)

    with patch(
        "src.analysis.investment_score.get_stock_info",
        return_value=FAKE_STOCK_INFO,
    ), patch(
        "src.analysis.investment_score.get_price_history",
        ticker_mock,
    ), patch(
        "src.analysis.market_analysis.get_price_history",
        benchmark_mock,
    ), patch(
        "src.analysis.market_analysis._expected_benchmark_session",
        return_value=BENCHMARK_SESSION,
    ), patch("sys.stdout", stdout):
        results = run_watchlist(watchlist)

    return results, stdout.getvalue(), ticker_mock, benchmark_mock


class WatchlistMissingDataTests(unittest.TestCase):

    def test_skips_missing_and_short_history_then_scores_later_ticker(self):

        def fake_price_history(symbol):
            if symbol == "NONE":
                return None
            if symbol == "SHORT":
                return make_history(5)
            if symbol in ("GOOD", "^GSPC", "QQQ"):
                return make_history(25)
            return None

        results, output, _, _ = run_with_mocks(
            ["NONE", "SHORT", "GOOD"],
            fake_price_history,
        )

        self.assertIn("Skipping NONE: no price history", output)
        self.assertIn("Skipping SHORT: not enough usable daily bars", output)

        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["symbol"], "GOOD")
        self.assertIn("technical_score", results[0]["technical"])
        self.assertIn("total_score", results[0])
        self.assertIn("GOOD", output)
        self.assertIn("/60", output)

    def test_skips_undefined_technical_signals_then_scores_later_ticker(self):
        histories = {
            "FLAT": make_history(25).assign(Close=100.0),
            "ZERO_VOLUME": make_history(25).assign(Volume=0),
            "GOOD": make_history(25),
            "^GSPC": make_history(25, include_volume=False),
            "QQQ": make_history(25, include_volume=False),
        }

        results, output, _, _ = run_with_mocks(
            ["FLAT", "ZERO_VOLUME", "GOOD"], histories.__getitem__
        )

        self.assertIn("Skipping FLAT: Technical analysis produced an invalid RSI value", output)
        self.assertIn("Skipping ZERO_VOLUME: Technical analysis cannot divide by zero", output)
        self.assertEqual([result["symbol"] for result in results], ["GOOD"])
        self.assertEqual(results[0]["max_score"], 60)

    def test_history_timeout_is_distinct_from_empty_history(self):
        skipped = {}
        with (
            patch("src.main.load_shared_market_score", return_value=(None, [])),
            patch("src.analysis.investment_score.get_stock_info", return_value=FAKE_STOCK_INFO),
            patch("src.data.market_data.yf.Ticker") as ticker,
            patch("sys.stdout", StringIO()),
        ):
            ticker.return_value.history.side_effect = [TimeoutError("private url"), None]
            self.assertEqual(run_watchlist(["SLOW", "EMPTY"], skipped=skipped), [])
        self.assertEqual(skipped, {"SLOW": "Price history request timed out", "EMPTY": "no price history"})

    def test_bad_fundamentals_skip_only_the_affected_tickers(self):
        valid = {"returnOnEquity": "0.20", "profitMargins": 0.18, "trailingPE": 20, "trailingEps": 6}
        fundamentals = [
            Mock(info={**valid, "returnOnEquity": {}}),
            Mock(info={**valid, "trailingEps": float("nan")}),
            Mock(info=valid),
        ]
        stdout = StringIO()
        with (
            patch("src.data.market_data.yf.Ticker", side_effect=fundamentals),
            patch("src.analysis.investment_score.get_price_history", return_value=make_history(25)) as prices,
            patch("src.analysis.market_analysis.get_price_history", return_value=make_history(25)),
            patch("src.analysis.market_analysis._expected_benchmark_session", return_value=BENCHMARK_SESSION),
            patch("sys.stdout", stdout),
        ):
            results = run_watchlist(["BAD_ROE", "BAD_EPS", "GOOD"])
        self.assertIn("Skipping BAD_ROE", stdout.getvalue())
        self.assertIn("return_on_equity", stdout.getvalue())
        self.assertIn("Skipping BAD_EPS", stdout.getvalue())
        self.assertIn("eps", stdout.getvalue())
        self.assertEqual([item["symbol"] for item in results], ["GOOD"])
        self.assertEqual(results[0]["max_score"], 60)
        prices.assert_called_once_with("GOOD")


class WatchlistBenchmarkTests(unittest.TestCase):

    def test_each_benchmark_is_fetched_once_for_multiple_tickers(self):

        def fake_price_history(symbol):
            if symbol in ("AAA", "BBB", "^GSPC", "QQQ"):
                return make_history(25)
            return None

        results, _, ticker_mock, benchmark_mock = run_with_mocks(
            ["AAA", "BBB"],
            fake_price_history,
        )

        self.assertEqual(len(results), 2)

        benchmark_symbols = [call.args[0] for call in benchmark_mock.call_args_list]
        self.assertEqual(benchmark_symbols.count("^GSPC"), 1)
        self.assertEqual(benchmark_symbols.count("QQQ"), 1)

        ticker_symbols = [call.args[0] for call in ticker_mock.call_args_list]
        self.assertEqual(ticker_symbols.count("AAA"), 1)
        self.assertEqual(ticker_symbols.count("BBB"), 1)

    def test_missing_or_short_benchmark_still_scores_tickers_as_partial(self):

        def fake_price_history(symbol):
            if symbol == "^GSPC":
                return None
            if symbol == "QQQ":
                return make_history(5, include_volume=False)
            if symbol in ("AAA", "BBB"):
                return make_history(25)
            return None

        results, output, _, _ = run_with_mocks(
            ["AAA", "BBB"],
            fake_price_history,
        )

        self.assertIn("Warning: S&P 500 (^GSPC) no price history.", output)
        self.assertIn("Warning: QQQ (QQQ) not enough usable daily bars", output)

        self.assertEqual(len(results), 2)
        self.assertEqual([result["symbol"] for result in results], ["AAA", "BBB"])

        for result in results:
            self.assertTrue(result["partial"])
            self.assertIsNone(result["market"])
            self.assertEqual(result["max_score"], 50)
            self.assertEqual(
                result["total_score"],
                result["fundamental"]["fundamental_score"]
                + result["technical"]["technical_score"],
            )

        self.assertIn("N/A", output)
        self.assertIn("/50 (partial)", output)
        self.assertNotIn("/60", output)

    def test_stale_and_nonfinite_benchmarks_yield_partial_scores(self):
        good = make_history(25, include_volume=False)
        stale = good.copy()
        stale.loc[stale.index[-1], "Close"] = float("nan")
        for bad, warning in (
            (stale, "latest usable close is from 2024-02-02; expected NYSE session 2024-02-05"),
            (good.assign(Close=float("inf")), "invalid closing prices"),
            (good.assign(Close=0), "invalid closing prices"),
        ):
            with self.subTest(warning=warning):
                def history(symbol):
                    if symbol == "QQQ":
                        return bad
                    if symbol == "^GSPC":
                        return good
                    return make_history(25)

                results, output, _, _ = run_with_mocks(["AAA", "BBB"], history)
                self.assertEqual([result["max_score"] for result in results], [50, 50])
                self.assertTrue(all(result["partial"] and result["market"] is None for result in results))
                self.assertIn(f"Warning: QQQ (QQQ) {warning}", output)

    def test_market_session_before_open_during_session_and_on_holidays(self):
        for clock, expected in (
            ("2024-02-05T14:29:00+00:00", date(2024, 2, 2)),
            ("2024-02-05T14:30:00+00:00", BENCHMARK_SESSION),
            ("2024-07-04T18:00:00+00:00", date(2024, 7, 3)),
            ("2024-07-06T18:00:00+00:00", date(2024, 7, 5)),
        ):
            with self.subTest(clock=clock):
                self.assertEqual(_expected_benchmark_session(datetime.fromisoformat(clock)), expected)

    def test_market_uses_same_dated_bars_after_nyse_opens(self):
        bars = make_history(25, include_volume=False).tz_localize("America/New_York")
        with patch("src.analysis.market_analysis.get_price_history", return_value=bars):
            market, warnings = load_shared_market_score(now=datetime.fromisoformat("2024-02-05T20:45:00+00:00"))
        self.assertEqual(market["market_score"], 10)
        self.assertEqual(warnings, [])

    def test_valid_benchmarks_produce_full_scores_out_of_60(self):

        def fake_price_history(symbol):
            if symbol in ("AAA", "BBB", "^GSPC", "QQQ"):
                return make_history(25)
            return None

        results, output, _, _ = run_with_mocks(
            ["AAA", "BBB"],
            fake_price_history,
        )

        self.assertEqual(len(results), 2)

        for result in results:
            self.assertFalse(result["partial"])
            self.assertEqual(result["max_score"], 60)
            self.assertIsNotNone(result["market"])
            self.assertEqual(
                result["total_score"],
                result["fundamental"]["fundamental_score"]
                + result["technical"]["technical_score"]
                + result["market"]["market_score"],
            )

        self.assertIn("/60", output)
        self.assertNotIn("N/A", output)
        self.assertNotIn("(partial)", output)


if __name__ == "__main__":
    unittest.main()
