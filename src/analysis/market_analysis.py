import logging
from datetime import datetime, timezone
from math import isfinite
from zoneinfo import ZoneInfo

import exchange_calendars

from src.data.market_data import get_price_history, prepare_benchmark_history


logger = logging.getLogger(__name__)

BENCHMARKS = (
    ("^GSPC", "S&P 500"),
    ("QQQ", "QQQ"),
)


def _score_benchmark(history):
    close = history["Close"]

    ma20 = close.rolling(window=20).mean().iloc[-1]
    current = close.iloc[-1]
    if not isfinite(current) or current <= 0 or not isfinite(ma20) or ma20 <= 0:
        raise ValueError("the latest close and moving average must be finite and positive")
    ratio = current / ma20
    if not isfinite(ratio):
        raise ValueError("price-to-moving-average ratio is not finite")

    if current > ma20:
        score = 5
        trend = "bullish"
    else:
        score = 2
        trend = "bearish"

    return score, trend, float(ratio)


def calculate_market_score(sp500_history, qqq_history):
    score = 0
    details = {}

    sp500_score, sp500_trend, sp500_ratio = _score_benchmark(sp500_history)
    score += sp500_score
    details["S&P500"] = {
        "score": sp500_score,
        "price_to_ma20_ratio": sp500_ratio,
        "trend": sp500_trend,
    }

    qqq_score, qqq_trend, qqq_ratio = _score_benchmark(qqq_history)
    score += qqq_score
    details["QQQ"] = {
        "score": qqq_score,
        "price_to_ma20_ratio": qqq_ratio,
        "trend": qqq_trend,
    }

    logger.info("Market score=%s details=%s", score, details)

    return {
        "market_score": score,
        "details": details,
    }


def _expected_benchmark_session(now):
    """Use today's NYSE session after its open; otherwise use the last session."""
    calendar = exchange_calendars.get_calendar("XNYS")
    ny_date = now.astimezone(ZoneInfo("America/New_York")).date()
    session = calendar.date_to_session(ny_date.isoformat(), direction="previous")
    if now < calendar.session_open(session):
        session = calendar.previous_session(session)
    return session.date()


def load_shared_market_score(*, now=None):
    """
    Fetch S&P 500 and QQQ once and build the shared market score.

    If either benchmark is missing, invalid, or stale, return None plus warnings.
    The market score is omitted rather than counted as zero.
    """

    logger.info("Calculating shared market score")
    expected_session = _expected_benchmark_session(now if now is not None else datetime.now(timezone.utc))
    histories = {}
    warnings = []

    for symbol, name in BENCHMARKS:
        try:
            history = get_price_history(symbol)
        except Exception as error:
            history = None
            reason = f"market data could not be fetched ({error})"
            warnings.append(f"Warning: {name} ({symbol}) {reason}.")
            continue

        usable, reason = prepare_benchmark_history(history)

        if usable is None:
            warnings.append(f"Warning: {name} ({symbol}) {reason}.")
            continue

        last_session = usable.index[-1].date()
        if last_session != expected_session:
            warnings.append(
                f"Warning: {name} ({symbol}) latest usable close is from {last_session}; "
                f"expected NYSE session {expected_session}."
            )
            continue

        histories[symbol] = usable

    if len(histories) != len(BENCHMARKS):
        logger.warning("Shared market score unavailable: %s", warnings)
        return None, warnings

    try:
        return calculate_market_score(histories["^GSPC"], histories["QQQ"]), warnings
    except ValueError as error:
        warnings.append(f"Warning: Market score unavailable ({error}).")
        return None, warnings


if __name__ == "__main__":
    from src.logging_setup import setup_logging

    setup_logging()

    result, warnings = load_shared_market_score()

    for warning in warnings:
        print(warning)

    print(result)
