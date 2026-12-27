import logging

import yfinance as yf


logger = logging.getLogger(__name__)

MIN_USABLE_BARS = 20
REQUIRED_HISTORY_COLUMNS = ("Close", "Volume")
REQUIRED_INFO_FIELDS = (
    "return_on_equity",
    "profit_margins",
    "pe_ratio",
    "eps",
)


def get_stock_info(symbol):
    logger.info("Fetching stock info for %s", symbol)

    try:
        stock = yf.Ticker(symbol)
        info = stock.info
    except Exception as exc:
        logger.error("Failed to fetch stock info for %s", symbol)
        raise RuntimeError(f"Failed to fetch stock info for {symbol}") from exc

    if not info:
        logger.error("Yahoo Finance returned no stock info for %s", symbol)
        raise ValueError(f"No stock info returned for {symbol}")

    stock_data = {
        "company": info.get("longName"),
        "sector": info.get("sector"),
        "current_price": info.get("currentPrice") or info.get("regularMarketPrice"),
        "market_cap": info.get("marketCap"),
        "pe_ratio": info.get("trailingPE"),
        "eps": info.get("trailingEps"),
        "volume": info.get("volume"),
        "average_volume": info.get("averageVolume"),
        "52_week_high": info.get("fiftyTwoWeekHigh"),
        "52_week_low": info.get("fiftyTwoWeekLow"),
        "return_on_equity": info.get("returnOnEquity"),
        "profit_margins": info.get("profitMargins"),
    }

    missing_fields = [
        field for field in REQUIRED_INFO_FIELDS if stock_data.get(field) is None
    ]

    if missing_fields:
        logger.error(
            "Stock info for %s is missing required fields: %s",
            symbol,
            ", ".join(missing_fields),
        )
        raise ValueError(
            f"Stock info for {symbol} is missing required fields: {', '.join(missing_fields)}"
        )

    logger.info("Fetched stock info for %s (%s)", symbol, stock_data.get("company"))
    return stock_data


def get_price_history(symbol):
    logger.info("Fetching price history for %s", symbol)

    try:
        stock = yf.Ticker(symbol)
        history = stock.history(period="6mo")
    except Exception:
        logger.error("Failed to fetch price history for %s", symbol)
        return None

    if history is None or history.empty:
        logger.error("No price history returned for %s", symbol)
        return None

    logger.info("Fetched %s rows of price history for %s", len(history), symbol)
    return history


def _usable_history(history, required_columns, label):
    if history is None or getattr(history, "empty", True):
        return None, f"no {label} history"

    for column in required_columns:
        if column not in history.columns:
            return None, f"missing required {column} data"

    usable = history.dropna(subset=list(required_columns))

    if len(usable) < MIN_USABLE_BARS:
        return None, (
            f"not enough usable daily bars ({len(usable)}; "
            f"need at least {MIN_USABLE_BARS})"
        )

    return usable, None


def prepare_price_history(history):
    """
    Check that stock history has Close, Volume, and at least 20 usable daily bars.

    Returns (usable_history, error_reason).
    error_reason is None when the history can be used for technical scoring.
    """

    return _usable_history(history, REQUIRED_HISTORY_COLUMNS, "price")


def prepare_benchmark_history(history):
    """
    Check that a benchmark has at least 20 usable daily closing prices.

    Volume is not required for S&P 500 or QQQ.
    """

    return _usable_history(history, ("Close",), "price")


if __name__ == "__main__":
    from src.logging_setup import setup_logging

    setup_logging()

    data = get_stock_info("AAPL")
    print(data)

    history = get_price_history("AAPL")
    print(history.head())
