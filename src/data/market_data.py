import yfinance as yf


MIN_USABLE_BARS = 20
REQUIRED_HISTORY_COLUMNS = ("Close", "Volume")


def get_stock_info(symbol):
    stock = yf.Ticker(symbol)

    info = stock.info

    return {
    "company": info.get("longName"),
    "sector": info.get("sector"),

    "current_price": info.get("currentPrice"),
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


def get_price_history(symbol):

    try:
        stock = yf.Ticker(symbol)
        history = stock.history(period="6mo")
    except Exception:
        return None

    if history is None or history.empty:
        return None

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

    data = get_stock_info("AAPL")

    print(data)

    history = get_price_history("AAPL")

    print(history.head())
