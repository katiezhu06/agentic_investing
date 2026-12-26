import logging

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
    ratio = current / ma20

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


def load_shared_market_score():
    """
    Fetch S&P 500 and QQQ once and build the shared market score.

    If either benchmark is missing or too short, return None plus warnings.
    The market score is omitted rather than counted as zero.
    """

    logger.info("Calculating shared market score")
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

        histories[symbol] = usable

    if len(histories) != len(BENCHMARKS):
        logger.warning("Shared market score unavailable: %s", warnings)
        return None, warnings

    return calculate_market_score(histories["^GSPC"], histories["QQQ"]), warnings


if __name__ == "__main__":
    from src.logging_setup import setup_logging

    setup_logging()

    result, warnings = load_shared_market_score()

    for warning in warnings:
        print(warning)

    print(result)
