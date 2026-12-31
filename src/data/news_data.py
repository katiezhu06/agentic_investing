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

# Headlines often omit the legal ending from the provider's company name.
_LEGAL_SUFFIX = re.compile(
    r"(?:[\s,]+(?:incorporated|inc|corporation|corp|company|co|limited|ltd|plc|llc|l\.?p|n\.?v|s\.?a)\.?)+$",
    re.IGNORECASE,
)


def _target_patterns(symbol, company_name=None):
    symbol = symbol.upper()
    patterns = list(_ALIAS_PATTERNS.get(symbol, []))
    if isinstance(company_name, str) and company_name.strip():
        name = " ".join(company_name.split())
        shortened = _LEGAL_SUFFIX.sub("", name).rstrip(" ,")
        shortened = re.sub(r"^the\s+", "", shortened, flags=re.IGNORECASE)
        patterns.append(_alias_pattern(name))
        if shortened != name and sum(char.isalnum() for char in shortened) >= 3:
            patterns.append(_alias_pattern(shortened))

    # A bare ticker like "ON" or "IT" is ambiguous; accept explicit ticker notation.
    if re.fullmatch(r"[A-Z][A-Z0-9]*(?:[.-][A-Z0-9]+)?", symbol):
        ticker = re.escape(symbol)
        patterns.append(re.compile(
            rf"(?<!\w)\${ticker}(?!\w|[.-]\w)|\(\s*{ticker}\s*\)|"
            rf"\b(?:NASDAQ|NYSE|AMEX|NYSEARCA)\s*:\s*{ticker}(?!\w|[.-]\w)"
        ))
    return patterns


def mentions_aliases(text, patterns):
    if not text:
        return False

    return any(pattern.search(text) for pattern in patterns)


def mentions_company(text, symbol, *, company_name=None):
    """True when text contains a company name, known alias, or explicit ticker."""

    return mentions_aliases(text, _target_patterns(symbol, company_name))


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


def extract_target_sentences(article, symbol, *, company_name=None):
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

    target_patterns = _target_patterns(symbol, company_name)
    other_patterns = other_company_patterns(symbol)
    kept = []

    for sentence in pieces:
        has_target = mentions_aliases(sentence, target_patterns)
        has_other = mentions_aliases(sentence, other_patterns)

        if has_target and not has_other:
            kept.append(sentence)

    return kept


def extract_target_text(article, symbol, *, company_name=None):
    return " ".join(extract_target_sentences(article, symbol, company_name=company_name))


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


def _normalize_article(article):
    """Keep only rows with text and a sortable Finnhub timestamp."""
    if not isinstance(article, dict):
        return None

    headline = article.get("headline")
    summary = article.get("summary")
    if not isinstance(headline, str) or not headline.strip():
        return None
    if summary is not None and not isinstance(summary, str):
        return None

    timestamp = article.get("datetime")
    if timestamp is None:
        timestamp = 0
    elif type(timestamp) not in (int, str):
        return None
    try:
        timestamp = int(timestamp)
    except ValueError:
        return None
    if timestamp < 0:
        return None

    return {**article, "summary": summary or "", "datetime": timestamp}


def _select_eligible_articles(articles, symbol, max_articles=MAX_ARTICLES, *, company_name=None):
    eligible = []
    seen_headlines = set()

    for article in articles:
        headline = article.get("headline") or ""

        if not headline.strip():
            continue

        if not extract_target_sentences(article, symbol, company_name=company_name):
            continue

        normalized = normalize_headline(headline)

        if normalized in seen_headlines:
            continue

        seen_headlines.add(normalized)
        eligible.append(
            {
                "headline": headline,
                "summary": article.get("summary") or "",
                "source": article.get("source"),
                "datetime": article.get("datetime") or 0,
                "url": article.get("url"),
            }
        )

    eligible.sort(key=lambda item: item.get("datetime", 0), reverse=True)
    return eligible[:max_articles]


def _http_get(url, params, api_key):
    import requests

    # Keep the key out of request URLs and do not forward it on redirects.
    return requests.get(
        url, params=params, headers={"X-Finnhub-Token": api_key}, timeout=10, allow_redirects=False
    )


def get_company_news(symbol, days=7, max_articles=MAX_ARTICLES, *, company_name=None):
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
    }

    try:
        response = _http_get(FINNHUB_NEWS_URL, params, api_key)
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

    valid_articles = []
    for row in articles:
        article = _normalize_article(row)
        if article is not None:
            valid_articles.append(article)

    if articles and not valid_articles:
        return {
            "status": "fetch_failed",
            "articles": [],
            "reason": "Finnhub returned no valid article rows",
        }

    return {
        "status": "ok",
        "articles": _select_eligible_articles(valid_articles, symbol, max_articles, company_name=company_name),
        "reason": None,
    }
