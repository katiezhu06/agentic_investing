from src.analysis.fundamental_analysis import calculate_fundamental_score
from src.data.market_data import get_stock_info
from src.analysis.technical_analysis import calculate_technical_score

from src.data.market_data import get_price_history, prepare_price_history


class InsufficientMarketDataError(Exception):
    """Raised when a ticker cannot be scored because market data is missing."""

    def __init__(self, symbol, reason):
        self.symbol = symbol
        self.reason = reason
        super().__init__(f"{symbol}: {reason}")


def calculate_investment_score(symbol, market=None):
    """
    Score one ticker.

    `market` is the shared market-environment result for this watchlist run.
    Pass None when benchmarks are unavailable so the total is marked partial
    instead of treating the market score as zero.
    """

    try:
        stock_data = get_stock_info(symbol)
    except Exception as error:
        raise InsufficientMarketDataError(
            symbol,
            f"market data could not be fetched ({error})",
        ) from error

    try:
        history = get_price_history(symbol)
    except Exception as error:
        raise InsufficientMarketDataError(
            symbol,
            f"market data could not be fetched ({error})",
        ) from error

    usable_history, reason = prepare_price_history(history)

    if usable_history is None:
        raise InsufficientMarketDataError(symbol, reason)

    fundamental = calculate_fundamental_score(stock_data)

    technical = calculate_technical_score(usable_history)

    market_available = market is not None

    total_score = (
        fundamental["fundamental_score"]
        +
        technical["technical_score"]
    )

    if market_available:
        total_score += market["market_score"]
        max_score = 60
    else:
        max_score = 50


    return {
        "symbol": symbol,
        "fundamental": fundamental,
        "technical": technical,
        "market": market,
        "total_score": total_score,
        "max_score": max_score,
        "partial": not market_available,
    }



if __name__ == "__main__":

    from src.analysis.market_analysis import load_shared_market_score

    market, warnings = load_shared_market_score()

    for warning in warnings:
        print(warning)

    result = calculate_investment_score("AAPL", market=market)

    print(result)
