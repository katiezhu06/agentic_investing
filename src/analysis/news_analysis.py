from math import isfinite
from numbers import Real

from src.data.news_data import extract_target_text, get_company_news


FINBERT_MODEL = "ProsusAI/finbert"

_finbert_classifier = None
_finbert_load_attempted = False
_finbert_error = None


def get_finbert_classifier():
    """Load FinBERT once and reuse it for the rest of the process."""

    global _finbert_classifier
    global _finbert_load_attempted
    global _finbert_error

    if _finbert_load_attempted:
        return _finbert_classifier

    _finbert_load_attempted = True

    try:
        from transformers import pipeline

        _finbert_classifier = pipeline(
            "text-classification",
            model=FINBERT_MODEL,
            top_k=None,
        )
    except Exception as error:
        _finbert_classifier = None
        _finbert_error = error.__class__.__name__
        print(f"Warning: FinBERT is unavailable ({_finbert_error}).")

    return _finbert_classifier


def _validate_probability(value):
    if (
        isinstance(value, bool)
        or not isinstance(value, Real)
        or not 0 <= value <= 1
        or not isfinite(value)
    ):
        raise ValueError("FinBERT returned an invalid probability")


def probabilities_from_finbert(result):
    scores = {}

    items = result[0] if result and isinstance(result[0], list) else result

    for item in items:
        label = item["label"].lower()
        if label in scores:
            raise ValueError("FinBERT returned a duplicate sentiment label")
        _validate_probability(item["score"])
        scores[label] = item["score"]

    if scores.keys() != {"positive", "neutral", "negative"}:
        raise ValueError("FinBERT did not return all three sentiment labels")

    return scores["positive"], scores["neutral"], scores["negative"]


def article_score_from_probabilities(positive_probability, negative_probability):
    _validate_probability(positive_probability)
    _validate_probability(negative_probability)
    score = 10 + 10 * (positive_probability - negative_probability)
    return max(0.0, min(20.0, score))


def score_text_with_finbert(text, classifier):
    result = classifier(text, truncation=True, max_length=512)
    positive, _, negative = probabilities_from_finbert(result)
    return article_score_from_probabilities(positive, negative)


def calculate_news_score(symbol, *, company_name=None):
    """
    Score a ticker's recent news from 0 to 20.

    Unavailable news is returned as news_score=None so the CLI can show
    N/A instead of filling in a neutral value.
    """

    fetched = get_company_news(symbol, company_name=company_name)

    if fetched["status"] != "ok":
        return {
            "news_score": None,
            "available": False,
            "status": "fetch_failed",
            "reason": fetched.get("reason"),
            "articles_analyzed": 0,
            "headlines": [],
        }

    if not fetched["articles"]:
        return {
            "news_score": None,
            "available": False,
            "status": "no_eligible_articles",
            "reason": "no eligible articles",
            "articles_analyzed": 0,
            "headlines": [],
        }

    classifier = get_finbert_classifier()

    if classifier is None:
        return {
            "news_score": None,
            "available": False,
            "status": "model_unavailable",
            "reason": "FinBERT is unavailable",
            "articles_analyzed": 0,
            "headlines": [],
        }

    article_scores = []
    headlines = []
    inference_failed = False

    for article in fetched["articles"]:
        text = extract_target_text(article, symbol, company_name=company_name)

        if not text.strip():
            continue

        try:
            score = score_text_with_finbert(text, classifier)
        except Exception:
            inference_failed = True
            continue

        article_scores.append(score)
        headlines.append(article["headline"])

    if not article_scores:
        return {
            "news_score": None,
            "available": False,
            "status": "inference_failed" if inference_failed else "no_eligible_articles",
            "reason": (
                "FinBERT inference failed for all eligible articles"
                if inference_failed
                else "no eligible articles"
            ),
            "articles_analyzed": 0,
            "headlines": [],
        }

    average_score = sum(article_scores) / len(article_scores)
    news_score = int(round(average_score))
    news_score = max(0, min(20, news_score))

    return {
        "news_score": news_score,
        "available": True,
        "status": "ok",
        "reason": None,
        "articles_analyzed": len(article_scores),
        "headlines": headlines,
    }
