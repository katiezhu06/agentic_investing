import os
import re
from datetime import datetime, timedelta


try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass


COMPANY_ALIASES = {
    "AAPL": [
        "aapl",
        "apple",
        "iphone",
        "ipad",
        "mac",
        "app store",
        "tim cook",
    ],
    "MSFT": [
        "msft",
        "microsoft",
        "windows",
        "azure",
        "copilot",
        "satya nadella",
    ],
    "NVDA": [
        "nvda",
        "nvidia",
        "geforce",
        "cuda",
        "jensen huang",
    ],
    "META": [
        "meta",
        "facebook",
        "instagram",
        "whatsapp",
        "zuckerberg",
    ],
    "AMZN": [
        "amzn",
        "amazon",
        "aws",
        "prime",
        "andy jassy",
    ],
}

# Extra names used only to detect mixed-company sentences.
OTHER_COMPANY_ALIASES = [
    "google",
    "alphabet",
    "samsung",
    "tesla",
    "intel",
    "tsmc",
    "netflix",
    "oracle",
]

MAX_ARTICLES = 10
FINNHUB_NEWS_URL = "https://finnhub.io/api/v1/company-news"


def _alias_pattern(alias):
    words = [re.escape(word) for word in alias.split()]
    return re.compile(r"\b" + r"\s+".join(words) + r"\b", re.IGNORECASE)


_ALIAS_PATTERNS = {
    symbol: [_alias_pattern(alias) for alias in aliases]
    for symbol, aliases in COMPANY_ALIASES.items()
}

_OTHER_PATTERNS = [_alias_pattern(alias) for alias in OTHER_COMPANY_ALIASES]


def mentions_aliases(text, patterns):
    if not text:
        return False

    return any(pattern.search(text) for pattern in patterns)


def mentions_company(text, symbol):
    """True when text mentions the ticker with word-boundary aliases."""

    return mentions_aliases(text, _ALIAS_PATTERNS.get(symbol.upper(), []))


def other_company_patterns(symbol):
    symbol = symbol.upper()
    patterns = list(_OTHER_PATTERNS)

    for other_symbol, other_patterns in _ALIAS_PATTERNS.items():
        if other_symbol != symbol:
            patterns.extend(other_patterns)

    return patterns


def split_sentences(text):
    if not text or not text.strip():
        return []

    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    return [part.strip() for part in parts if part.strip()]


def extract_target_sentences(article, symbol):
    """
    Keep sentences clearly about the target company.

    Skip a sentence if it mentions the target and another company, because
    the sentiment cannot be attributed reliably.
    """

    headline = article.get("headline") or ""
    summary = article.get("summary") or ""
    pieces = []

    if headline.strip():
        pieces.append(headline.strip())

    pieces.extend(split_sentences(summary))

    target_patterns = _ALIAS_PATTERNS.get(symbol.upper(), [])
    other_patterns = other_company_patterns(symbol)
    kept = []

    for sentence in pieces:
        has_target = mentions_aliases(sentence, target_patterns)
        has_other = mentions_aliases(sentence, other_patterns)

        if has_target and not has_other:
            kept.append(sentence)

    return kept


def extract_target_text(article, symbol):
    return " ".join(extract_target_sentences(article, symbol))


def normalize_headline(headline):
    text = (headline or "").lower().strip()
    text = re.sub(r"\s+", " ", text)
    return text


def get_date_range(days=7):
    end_date = datetime.now()
    start_date = end_date - timedelta(days=days)

    return (
        start_date.strftime("%Y-%m-%d"),
        end_date.strftime("%Y-%m-%d"),
    )


def _select_eligible_articles(articles, symbol, max_articles=MAX_ARTICLES):
    eligible = []
    seen_headlines = set()

    for article in articles:
        headline = article.get("headline") or ""
        summary = article.get("summary") or ""

        if not headline.strip():
            continue

        combined = f"{headline} {summary}"

        if not mentions_company(combined, symbol):
            continue

        if not extract_target_sentences(article, symbol):
            continue

        normalized = normalize_headline(headline)

        if normalized in seen_headlines:
            continue

        seen_headlines.add(normalized)
        eligible.append(
            {
                "headline": headline,
                "summary": summary,
                "source": article.get("source"),
                "datetime": article.get("datetime") or 0,
                "url": article.get("url"),
            }
        )

    eligible.sort(key=lambda item: item.get("datetime", 0), reverse=True)
    return eligible[:max_articles]


def _http_get(url, params):
    import requests

    return requests.get(url, params=params, timeout=10)


def get_company_news(symbol, days=7, max_articles=MAX_ARTICLES):
    """
    Fetch and filter recent Finnhub company news.

    Returns a dict with:
      status: "ok", "fetch_failed"
      articles: eligible articles (may be empty)
      reason: short explanation when the fetch failed
    """

    api_key = os.getenv("FINNHUB_API_KEY")

    if not api_key:
        return {
            "status": "fetch_failed",
            "articles": [],
            "reason": "FINNHUB_API_KEY is not set",
        }

    from_date, to_date = get_date_range(days)

    params = {
        "symbol": symbol,
        "from": from_date,
        "to": to_date,
        "token": api_key,
    }

    try:
        response = _http_get(FINNHUB_NEWS_URL, params)
    except Exception as error:
        return {
            "status": "fetch_failed",
            "articles": [],
            "reason": f"Finnhub request failed ({error.__class__.__name__})",
        }

    if response.status_code != 200:
        return {
            "status": "fetch_failed",
            "articles": [],
            "reason": f"Finnhub returned status {response.status_code}",
        }

    try:
        articles = response.json()
    except ValueError:
        return {
            "status": "fetch_failed",
            "articles": [],
            "reason": "Finnhub returned invalid JSON",
        }

    if not isinstance(articles, list):
        return {
            "status": "fetch_failed",
            "articles": [],
            "reason": "Finnhub returned an unexpected payload",
        }

    return {
        "status": "ok",
        "articles": _select_eligible_articles(articles, symbol, max_articles),
        "reason": None,
    }
