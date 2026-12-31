import unittest
from io import StringIO
from unittest.mock import Mock, patch

from src.main import run_watchlist
from tests.test_news_score import fake_classifier_result
from tests.test_watchlist_missing_data import BENCHMARK_SESSION, FAKE_STOCK_INFO, make_history


def fake_history(symbol):
    if symbol in ("AAA", "BBB", "^GSPC", "QQQ"):
        return make_history(25)
    return None


class WatchlistNewsIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch(
            "src.analysis.market_analysis._expected_benchmark_session",
            return_value=BENCHMARK_SESSION,
        ))

    def test_company_outside_builtin_aliases_gets_a_target_specific_news_score(self):
        response = Mock(status_code=200)
        response.json.return_value = [{
            "headline": "Home Depot and Apple reported earnings",
            "summary": "Home Depot raised its outlook. Apple lowered its guidance.",
        }]
        classifier = Mock(return_value=fake_classifier_result(0.8, 0.1))
        with (
            patch.dict("os.environ", {"FINNHUB_API_KEY": "test-key"}),
            patch("src.data.news_data._http_get", return_value=response) as fetch,
            patch("src.analysis.news_analysis.get_finbert_classifier", return_value=classifier),
            patch("src.analysis.investment_score.get_stock_info",
                  return_value={**FAKE_STOCK_INFO, "company": "The Home Depot, Inc."}) as get_info,
            patch("src.analysis.investment_score.get_price_history", return_value=make_history(25)),
            patch("src.analysis.market_analysis.get_price_history", return_value=make_history(25)),
            patch("sys.stdout", new_callable=StringIO),
        ):
            [result] = run_watchlist(["HD"], include_news=True)

        get_info.assert_called_once_with("HD")
        self.assertEqual(fetch.call_args.args[1]["symbol"], "HD")
        classifier.assert_called_once_with("Home Depot raised its outlook.", truncation=True, max_length=512)
        self.assertEqual(result["news"]["news_score"], 17)
        self.assertEqual(result["news"]["articles_analyzed"], 1)
        self.assertEqual(result["max_score"], 80)

    def test_bad_finnhub_feed_keeps_core_scores_and_later_tickers(self):
        feeds = [
            [{"headline": "Apple beat estimates"}],
            [None, {"headline": 42}],
            [{"headline": "Nvidia beat estimates"}],
        ]
        responses = []
        for feed in feeds:
            response = Mock(status_code=200)
            response.json.return_value = feed
            responses.append(response)

        with (
            patch.dict("os.environ", {"FINNHUB_API_KEY": "test-key"}),
            patch("src.data.news_data._http_get", side_effect=responses),
            patch("src.analysis.news_analysis.get_finbert_classifier",
                  return_value=Mock(return_value=fake_classifier_result(0.8, 0.1))),
            patch("src.analysis.investment_score.get_stock_info", return_value=FAKE_STOCK_INFO),
            patch("src.analysis.investment_score.get_price_history", return_value=make_history(25)),
            patch("src.analysis.market_analysis.get_price_history", return_value=make_history(25)),
            patch("sys.stdout", new_callable=StringIO) as stdout,
        ):
            results = run_watchlist(["AAPL", "MSFT", "NVDA"], include_news=True)

        self.assertEqual([result["symbol"] for result in results], ["AAPL", "MSFT", "NVDA"])
        self.assertEqual([result["max_score"] for result in results], [80, 60, 80])
        self.assertEqual(results[1]["news"]["status"], "fetch_failed")
        self.assertIn("News unavailable for MSFT: Finnhub returned no valid article rows", stdout.getvalue())

    def test_news_failure_still_scores_other_components(self):
        stdout = StringIO()

        failed_news = {
            "news_score": None,
            "available": False,
            "status": "fetch_failed",
            "reason": "Finnhub returned status 500",
            "articles_analyzed": 0,
            "headlines": [],
        }

        with patch(
            "src.analysis.investment_score.get_stock_info",
            return_value=FAKE_STOCK_INFO,
        ), patch(
            "src.analysis.investment_score.get_price_history",
            side_effect=fake_history,
        ), patch(
            "src.analysis.market_analysis.get_price_history",
            side_effect=fake_history,
        ), patch(
            "src.analysis.news_analysis.calculate_news_score",
            return_value=failed_news,
        ), patch("sys.stdout", stdout):
            results = run_watchlist(["AAA", "BBB"], include_news=True)

        output = stdout.getvalue()

        self.assertEqual(len(results), 2)

        for result in results:
            self.assertTrue(result["partial"])
            self.assertEqual(result["max_score"], 60)
            self.assertIsNotNone(result["market"])
            self.assertIsNone(result["news"]["news_score"])
            self.assertEqual(
                result["total_score"],
                result["fundamental"]["fundamental_score"]
                + result["technical"]["technical_score"]
                + result["market"]["market_score"],
            )

        self.assertIn("News (/20)", output)
        self.assertIn("N/A", output)
        self.assertIn("/60 (partial)", output)
        self.assertIn("News unavailable for AAA", output)

    def test_news_and_market_available_use_max_score_80(self):
        stdout = StringIO()

        ok_news = {
            "news_score": 17,
            "available": True,
            "status": "ok",
            "reason": None,
            "articles_analyzed": 1,
            "headlines": ["Apple reported strong quarterly revenue growth."],
        }

        with patch(
            "src.analysis.investment_score.get_stock_info",
            return_value=FAKE_STOCK_INFO,
        ), patch(
            "src.analysis.investment_score.get_price_history",
            side_effect=fake_history,
        ), patch(
            "src.analysis.market_analysis.get_price_history",
            side_effect=fake_history,
        ), patch(
            "src.analysis.news_analysis.calculate_news_score",
            return_value=ok_news,
        ), patch("sys.stdout", stdout):
            results = run_watchlist(["AAA"], include_news=True)

        self.assertEqual(results[0]["max_score"], 80)
        self.assertFalse(results[0]["partial"])
        self.assertEqual(
            results[0]["total_score"],
            results[0]["fundamental"]["fundamental_score"]
            + results[0]["technical"]["technical_score"]
            + results[0]["market"]["market_score"]
            + 17,
        )
        self.assertIn("/80", stdout.getvalue())
        self.assertNotIn("(partial)", stdout.getvalue())

    def test_news_without_market_uses_max_score_70(self):

        def missing_benchmarks(symbol):
            if symbol in ("AAA",):
                return make_history(25)
            return None

        ok_news = {
            "news_score": 12,
            "available": True,
            "status": "ok",
            "reason": None,
            "articles_analyzed": 1,
            "headlines": ["Apple reported strong quarterly revenue growth."],
        }

        stdout = StringIO()

        with patch(
            "src.analysis.investment_score.get_stock_info",
            return_value=FAKE_STOCK_INFO,
        ), patch(
            "src.analysis.investment_score.get_price_history",
            side_effect=missing_benchmarks,
        ), patch(
            "src.analysis.market_analysis.get_price_history",
            side_effect=missing_benchmarks,
        ), patch(
            "src.analysis.news_analysis.calculate_news_score",
            return_value=ok_news,
        ), patch("sys.stdout", stdout):
            results = run_watchlist(["AAA"], include_news=True)

        self.assertEqual(results[0]["max_score"], 70)
        self.assertTrue(results[0]["partial"])
        self.assertIn("/70 (partial)", stdout.getvalue())


if __name__ == "__main__":
    unittest.main()
