import unittest
from unittest.mock import Mock, patch

from src.analysis.news_analysis import (
    article_score_from_probabilities,
    calculate_news_score,
    score_text_with_finbert,
)
from src.data.news_data import extract_target_text
from tests.fixtures.news_target_vs_whole import LABELED_MIXED_ARTICLE


def fake_classifier_result(positive, negative):
    neutral = max(0.0, 1.0 - positive - negative)
    return [
        [
            {"label": "positive", "score": positive},
            {"label": "neutral", "score": neutral},
            {"label": "negative", "score": negative},
        ]
    ]


class NewsScoreFormulaTests(unittest.TestCase):

    def test_article_score_formula(self):
        score = article_score_from_probabilities(0.8, 0.1)
        self.assertAlmostEqual(score, 10 + 10 * (0.8 - 0.1))

    def test_ticker_score_averages_then_rounds_once(self):
        articles = [
            {
                "headline": "Apple beat estimates",
                "summary": "Apple beat estimates.",
                "datetime": 2,
            },
            {
                "headline": "Apple demand is mixed",
                "summary": "Apple demand is mixed.",
                "datetime": 1,
            },
        ]

        scores = {0: (0.9, 0.05), 1: (0.4, 0.4)}
        call_count = {"n": 0}

        def fake_classifier(text, **kwargs):
            index = call_count["n"]
            call_count["n"] += 1
            positive, negative = scores[index]
            return fake_classifier_result(positive, negative)

        fetched = {"status": "ok", "articles": articles, "reason": None}

        with patch(
            "src.analysis.news_analysis.get_company_news",
            return_value=fetched,
        ), patch(
            "src.analysis.news_analysis.get_finbert_classifier",
            return_value=fake_classifier,
        ):
            result = calculate_news_score("AAPL")

        expected_average = (
            article_score_from_probabilities(0.9, 0.05)
            + article_score_from_probabilities(0.4, 0.4)
        ) / 2

        self.assertTrue(result["available"])
        self.assertEqual(result["news_score"], int(round(expected_average)))
        self.assertEqual(result["articles_analyzed"], 2)
        self.assertEqual(len(result["headlines"]), 2)

    def test_empty_feed_is_not_a_failed_request(self):
        with patch(
            "src.analysis.news_analysis.get_company_news",
            return_value={"status": "ok", "articles": [], "reason": None},
        ), patch(
            "src.analysis.news_analysis.get_finbert_classifier",
            return_value=lambda *args, **kwargs: fake_classifier_result(0.9, 0.05),
        ):
            result = calculate_news_score("AAPL")

        self.assertEqual(result["status"], "no_eligible_articles")
        self.assertIsNone(result["news_score"])

        with patch(
            "src.analysis.news_analysis.get_company_news",
            return_value={
                "status": "fetch_failed",
                "articles": [],
                "reason": "Finnhub returned status 500",
            },
        ):
            failed = calculate_news_score("AAPL")

        self.assertEqual(failed["status"], "fetch_failed")
        self.assertIsNone(failed["news_score"])

    def test_model_unavailable_does_not_use_neutral_score(self):
        with patch(
            "src.analysis.news_analysis.get_company_news",
            return_value={
                "status": "ok",
                "articles": [
                    {
                        "headline": "Apple reported strong quarterly revenue growth",
                        "summary": "Apple reported strong quarterly revenue growth.",
                    }
                ],
                "reason": None,
            },
        ), patch(
            "src.analysis.news_analysis.get_finbert_classifier",
            return_value=None,
        ):
            result = calculate_news_score("AAPL")

        self.assertEqual(result["status"], "model_unavailable")
        self.assertIsNone(result["news_score"])


class FinbertInferenceTests(unittest.TestCase):
    def test_bad_probabilities_are_inference_failures_not_scores(self):
        fetched = {"status": "ok", "articles": [{"headline": "Apple beat estimates"}]}
        incomplete = fake_classifier_result(0.8, 0.1)
        incomplete[0].pop(1)  # No neutral probability.
        bad_neutral = fake_classifier_result(0.8, 0.1)
        bad_neutral[0][1]["score"] = float("nan")

        for bad_output in (
            fake_classifier_result(float("nan"), 0.1),
            fake_classifier_result(float("inf"), 0.1),
            fake_classifier_result(1.2, 0.1),
            fake_classifier_result(0.8, -0.1),
            bad_neutral,
            incomplete,
        ):
            with (
                self.subTest(bad_output=bad_output),
                patch("src.analysis.news_analysis.get_company_news", return_value=fetched),
                patch(
                    "src.analysis.news_analysis.get_finbert_classifier",
                    return_value=Mock(return_value=bad_output),
                ),
            ):
                result = calculate_news_score("AAPL")
            self.assertEqual(result["status"], "inference_failed")
            self.assertIsNone(result["news_score"])
            self.assertEqual(result["articles_analyzed"], 0)

    def test_direct_formula_rejects_nonfinite_probabilities(self):
        with self.assertRaisesRegex(ValueError, "invalid probability"):
            article_score_from_probabilities(float("nan"), 0.1)

    def test_inference_failures_are_distinct_from_no_eligible_articles(self):
        articles = [
            {"headline": "Apple beat estimates"},
            {"headline": "Apple raised its guidance"},
        ]
        fetched = {"status": "ok", "articles": articles, "reason": None}

        for all_failed in (True, False):
            with self.subTest(all_failed=all_failed):
                second_result = (
                    RuntimeError("model error")
                    if all_failed
                    else fake_classifier_result(0.8, 0.1)
                )
                classifier = Mock(
                    side_effect=[RuntimeError("model error"), second_result]
                )

                with patch(
                    "src.analysis.news_analysis.get_company_news",
                    return_value=fetched,
                ), patch(
                    "src.analysis.news_analysis.get_finbert_classifier",
                    return_value=classifier,
                ):
                    result = calculate_news_score("AAPL")

                self.assertEqual(classifier.call_count, 2)
                if all_failed:
                    self.assertFalse(result["available"])
                    self.assertIsNone(result["news_score"])
                    self.assertEqual(result["status"], "inference_failed")
                    self.assertIn("FinBERT inference failed", result["reason"])
                    self.assertEqual(result["articles_analyzed"], 0)
                    self.assertEqual(result["headlines"], [])
                else:
                    self.assertTrue(result["available"])
                    self.assertEqual(result["news_score"], 17)
                    self.assertEqual(result["articles_analyzed"], 1)
                    self.assertEqual(result["headlines"], ["Apple raised its guidance"])


class TargetSpecificScoringRegressionTests(unittest.TestCase):

    def test_target_specific_text_scores_differently_from_whole_article(self):
        article = LABELED_MIXED_ARTICLE
        target_text = extract_target_text(article, article["symbol"])
        whole_text = f"{article['headline']}. {article['summary']}"

        def fake_classifier(text, **kwargs):
            if "microsoft" in text.lower():
                return fake_classifier_result(0.2, 0.7)
            return fake_classifier_result(0.9, 0.05)

        whole_score = score_text_with_finbert(whole_text, fake_classifier)
        target_score = score_text_with_finbert(target_text, fake_classifier)

        self.assertNotEqual(whole_score, target_score)
        self.assertGreater(target_score, whole_score)


if __name__ == "__main__":
    unittest.main()
