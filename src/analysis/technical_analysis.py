import logging

import pandas as pd


logger = logging.getLogger(__name__)

MIN_HISTORY_ROWS = 20


class TechnicalDataError(ValueError):
    """The available price history cannot produce a technical score."""


def _require_price_history(price_history):
    if price_history is None:
        logger.error("Technical analysis received no price history")
        raise TechnicalDataError("Technical analysis received no price history")

    if price_history.empty:
        logger.error("Technical analysis received empty price history")
        raise TechnicalDataError("Technical analysis received empty price history")

    if len(price_history) < MIN_HISTORY_ROWS:
        logger.error(
            "Technical analysis needs at least %s rows, got %s",
            MIN_HISTORY_ROWS,
            len(price_history),
        )
        raise TechnicalDataError(
            f"Technical analysis needs at least {MIN_HISTORY_ROWS} rows of price history"
        )


def _require_number(value, label):
    if value is None or pd.isna(value):
        logger.error("Technical analysis produced an invalid %s value", label)
        raise TechnicalDataError(f"Technical analysis produced an invalid {label} value")

    return float(value)


def calculate_rsi(history):

    close = history["Close"]

    delta = close.diff()

    gain = delta.clip(lower=0)

    loss = -delta.clip(upper=0)

    average_gain = gain.rolling(window=14).mean()

    average_loss = loss.rolling(window=14).mean()

    rs = average_gain / average_loss.replace(0, pd.NA)

    rsi = 100 - (100 / (1 + rs))

    rsi = rsi.mask((average_loss == 0) & (average_gain > 0), 100)
    rsi = rsi.mask((average_loss == 0) & (average_gain == 0), pd.NA)

    return rsi

def calculate_rsi_score(rsi):

    rsi = _require_number(rsi, "RSI")

    if rsi < 30:
        return 8

    elif rsi < 50:
        return 6

    elif rsi < 70:
        return 7

    else:
        return 3

def calculate_volume_ratio(history):

    volume = history["Volume"]

    average_volume = volume.rolling(window=20).mean().iloc[-1]

    current_volume = volume.iloc[-1]

    average_volume = _require_number(average_volume, "average volume")
    current_volume = _require_number(current_volume, "current volume")

    if average_volume == 0:
        logger.error("Technical analysis cannot divide by zero average volume")
        raise TechnicalDataError("Technical analysis cannot divide by zero average volume")

    volume_ratio = current_volume / average_volume

    return volume_ratio


def calculate_volume_ratio_score(volume_ratio):

    volume_ratio = _require_number(volume_ratio, "volume ratio")

    if volume_ratio > 1.5:
        return 5

    elif volume_ratio > 1:
        return 3

    else:
        return 1

def calculate_technical_score(price_history):
    _require_price_history(price_history)

    score = 0

    details = {}

    # =====================
    # Moving Average
    # =====================

    close_price = price_history["Close"]

    ma20 = _require_number(close_price.rolling(window=20).mean().iloc[-1], "20-day moving average")

    current_price = _require_number(close_price.iloc[-1], "current price")

    if current_price > ma20:
        ma_score = 7
    else:
        ma_score = 3

    score += ma_score

    details["Moving Average"] = ma_score

    # =====================
    # RSI
    # =====================
    rsi = calculate_rsi(price_history)

    latest_rsi = rsi.iloc[-1]

    rsi_score = calculate_rsi_score(latest_rsi)

    score += rsi_score

    details["RSI"] = rsi_score

    # =====================
    # Volume Ratio
    # =====================
    volume_ratio = calculate_volume_ratio(price_history)

    volume_ratio_score = calculate_volume_ratio_score(volume_ratio)

    score += volume_ratio_score

    details["Volume Ratio"] = volume_ratio_score

    logger.info("Technical score=%s details=%s", score, details)

    return {
    "technical_score": score,
    "details": details,
}



# =====================

# Test

# =====================

if __name__ == "__main__":
    from src.logging_setup import setup_logging
    from src.data.market_data import get_price_history

    setup_logging()

    history = get_price_history("AAPL")

    result = calculate_technical_score(history)

    print(result)
