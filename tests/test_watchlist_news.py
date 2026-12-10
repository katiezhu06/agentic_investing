import unittest
from io import StringIO
from unittest.mock import patch

from tests.test_watchlist_missing_data import FAKE_STOCK_INFO, make_history
from src.main import run_watchlist


def fake_history(symbol):
    if symbol in ("AAA", "BBB", "^GSPC", "QQQ"):
        return make_history(25)
    return None


class WatchlistNewsIntegrationTests(unittest.TestCase):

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
