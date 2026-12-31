import unittest
from unittest.mock import Mock, patch

from src.data.news_data import (
    _select_eligible_articles,
    extract_target_sentences,
    extract_target_text,
    get_company_news,
    mentions_company,
    normalize_headline,
)
from tests.fixtures.news_target_vs_whole import LABELED_MIXED_ARTICLE


class AliasMatchingTests(unittest.TestCase):

    def test_short_alias_does_not_match_inside_longer_word(self):
        self.assertFalse(mentions_company("The machine learning boom continues.", "AAPL"))
        self.assertFalse(mentions_company("Primary demand is slowing.", "AMZN"))

    def test_word_boundary_matches_company_and_alias(self):
        self.assertTrue(mentions_company("Apple unveils a new Mac today.", "AAPL"))
        self.assertTrue(mentions_company("AAPL reported earnings.", "AAPL"))

    def test_explicit_ticker_works_without_a_company_name(self):
        self.assertTrue(mentions_company("Results look strong for $ON.", "ON"))
        self.assertTrue(mentions_company("Shares of a chipmaker (ON) gained.", "ON"))
        self.assertTrue(mentions_company("NASDAQ: ON reported earnings.", "ON"))
        self.assertFalse(mentions_company("The market rallied ON the report.", "ON"))
        self.assertFalse(mentions_company("Results look strong for $ONE.", "ON"))
        self.assertFalse(mentions_company("Results look strong for $BRK.B.", "BRK"))

    def test_provider_name_matches_without_legal_suffix_but_not_inside_another_word(self):
        name = "The Home Depot, Inc."
        self.assertTrue(mentions_company("Home Depot raised its outlook.", "HD", company_name=name))
        self.assertFalse(mentions_company("Home Depots raised its outlook.", "HD", company_name=name))


class DedupAndMultiCompanyTests(unittest.TestCase):

    def test_duplicate_normalized_headlines_are_removed(self):
        articles = [
            {
                "headline": "Apple Reports Earnings",
                "summary": "Apple beat estimates.",
                "datetime": 200,
                "url": "https://example.com/a",
            },
            {
                "headline": "  apple   reports earnings ",
                "summary": "Apple beat estimates again.",
                "datetime": 100,
                "url": "https://example.com/b",
            },
        ]

        selected = _select_eligible_articles(articles, "AAPL")

        self.assertEqual(len(selected), 1)
        self.assertEqual(normalize_headline(selected[0]["headline"]), "apple reports earnings")

    def test_multi_company_sentences_are_skipped(self):
        article = {
            "headline": "Apple and Microsoft rally",
            "summary": (
                "Apple reported strong quarterly revenue growth. "
                "Microsoft also posted a record quarter."
            ),
        }

        sentences = extract_target_sentences(article, "AAPL")

        self.assertEqual(
            sentences,
            ["Apple reported strong quarterly revenue growth."],
        )
        self.assertNotIn("Microsoft", extract_target_text(article, "AAPL"))

    def test_target_specific_text_differs_from_whole_article(self):
        article = LABELED_MIXED_ARTICLE
        target_text = extract_target_text(article, article["symbol"])
        whole_text = f"{article['headline']}. {article['summary']}"

        self.assertEqual(extract_target_sentences(article, "AAPL"), article["target_sentences"])
        self.assertNotEqual(target_text, whole_text)
        self.assertNotIn("Microsoft", target_text)


class FinnhubFetchStatusTests(unittest.TestCase):

    def test_api_key_is_in_the_header_only_and_redirects_are_disabled(self):
        dummy_key = "synthetic-finnhub-key"
        response = Mock(status_code=200)
        response.json.return_value = []
        with (
            patch.dict("os.environ", {"FINNHUB_API_KEY": dummy_key}),
            patch("requests.Session.send", return_value=response) as send,
        ):
            result = get_company_news("AAPL")
        self.assertEqual(result["status"], "ok")
        request = send.call_args.args[0]
        self.assertNotIn(dummy_key, request.url)
        self.assertNotIn("token=", request.url)
        self.assertEqual(request.headers["X-Finnhub-Token"], dummy_key)
        self.assertFalse(send.call_args.kwargs["allow_redirects"])

    def test_malformed_rows_are_discarded_and_timestamps_are_normalized(self):
        response = Mock(status_code=200)
        response.json.return_value = [
            None,
            {"headline": 42},
            {"headline": "Apple bad summary", "summary": {}},
            {"headline": "Apple bad time", "datetime": "not-a-timestamp"},
            {"headline": "Apple earnings", "datetime": 100},
            {"headline": "Apple raises guidance", "datetime": "200"},
        ]
        with (
            patch.dict("os.environ", {"FINNHUB_API_KEY": "test-key"}),
            patch("src.data.news_data._http_get", return_value=response),
        ):
            result = get_company_news("AAPL")
        self.assertEqual(result["status"], "ok")
        self.assertEqual(
            [article["headline"] for article in result["articles"]],
            ["Apple raises guidance", "Apple earnings"],
        )
        self.assertEqual([article["datetime"] for article in result["articles"]], [200, 100])

    def test_empty_feed_is_ok_with_no_articles(self):
        response = Mock()
        response.status_code = 200
        response.json.return_value = []

        with patch.dict("os.environ", {"FINNHUB_API_KEY": "test-key"}), patch(
            "src.data.news_data._http_get",
            return_value=response,
        ):
            result = get_company_news("AAPL")

        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["articles"], [])
        self.assertIsNone(result["reason"])

    def test_failed_request_is_fetch_failed(self):
        response = Mock()
        response.status_code = 500
        response.json.return_value = {"error": "server"}

        with patch.dict("os.environ", {"FINNHUB_API_KEY": "test-key"}), patch(
            "src.data.news_data._http_get",
            return_value=response,
        ):
            result = get_company_news("AAPL")

        self.assertEqual(result["status"], "fetch_failed")
        self.assertEqual(result["articles"], [])
        self.assertIn("500", result["reason"])
        self.assertNotIn("test-key", result["reason"])


if __name__ == "__main__":
    unittest.main()
