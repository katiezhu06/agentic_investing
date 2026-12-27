import logging
from math import isfinite
from numbers import Real

import pandas as pd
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


class MarketDataError(ValueError):
    """A provider failure or validation message safe to display in run history."""


def _request_error(source, exc):
    # Keep provider URLs and other raw request details out of saved records.
    if "timeout" in type(exc).__name__.lower():
        return MarketDataError(f"{source} request timed out")
    return MarketDataError(f"{source} request failed")


def _finite_number(value):
    """Convert provider numbers (including numeric strings) or return None."""
    if isinstance(value, bool) or not isinstance(value, (Real, str)):
        return None
    try:
        number = float(value)
    except (ValueError, OverflowError):
        return None
    return number if isfinite(number) else None


def get_stock_info(symbol):
    logger.info("Fetching stock info for %s", symbol)

    try:
        stock = yf.Ticker(symbol)
        info = stock.info
    except Exception as exc:
        logger.error("Failed to fetch stock info for %s", symbol)
        raise _request_error("Stock info", exc) from exc

    if not isinstance(info, dict) or not info:
        logger.error("Yahoo Finance returned no stock info for %s", symbol)
        raise MarketDataError(f"No stock info returned for {symbol}")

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

    for field in REQUIRED_INFO_FIELDS:
        stock_data[field] = _finite_number(stock_data[field])

    invalid_fields = [field for field in REQUIRED_INFO_FIELDS if stock_data[field] is None]
    if invalid_fields:
        raise MarketDataError(
            f"Stock info is missing or has invalid fundamentals: {', '.join(invalid_fields)}"
        )

    logger.info("Fetched stock info for %s (%s)", symbol, stock_data.get("company"))
    return stock_data


def get_price_history(symbol):
    logger.info("Fetching price history for %s", symbol)

    try:
        stock = yf.Ticker(symbol)
        history = stock.history(period="6mo")
    except Exception as exc:
        raise _request_error("Price history", exc) from exc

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

    usable, reason = _usable_history(history, ("Close",), "price")
    if usable is None:
        return None, reason

    window = usable.tail(MIN_USABLE_BARS).copy()
    dates = window.index
    if (
        not isinstance(dates, pd.DatetimeIndex)
        or dates.hasnans
        or not dates.is_monotonic_increasing
        or not dates.normalize().is_unique
    ):
        return None, "invalid daily bar dates"

    prices = [_finite_number(value) for value in window["Close"]]
    if any(price is None or price <= 0 for price in prices):
        return None, "invalid closing prices (expected finite, positive values)"
    window["Close"] = prices
    return window, None


if __name__ == "__main__":
    from src.logging_setup import setup_logging

    setup_logging()

    data = get_stock_info("AAPL")
    print(data)

    history = get_price_history("AAPL")
    print(history.head())
