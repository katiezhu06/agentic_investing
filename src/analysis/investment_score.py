import logging

from src.analysis.fundamental_analysis import calculate_fundamental_score
from src.analysis.technical_analysis import TechnicalDataError, calculate_technical_score
from src.data.market_data import get_stock_info
from src.data.market_data import get_price_history, prepare_price_history


logger = logging.getLogger(__name__)


class InsufficientMarketDataError(Exception):
    """Raised when a ticker cannot be scored because market data is missing."""

    def __init__(self, symbol, reason):
        self.symbol = symbol
        self.reason = reason
        super().__init__(f"{symbol}: {reason}")


def calculate_investment_score(symbol, market=None, include_news=False):
    """
    Score one ticker.

    `market` is the shared market-environment result for this watchlist run.
    Pass None when benchmarks are unavailable so the total is marked partial
    instead of treating the market score as zero.

    News is optional. When include_news is True but news cannot be scored,
    those 20 points are left out of max_score rather than filled with a
    neutral value.
    """

    if not symbol:
        logger.error("Investment score requires a symbol")
        raise ValueError("Investment score requires a symbol")

    logger.info("Calculating investment score for %s", symbol)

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
    try:
        technical = calculate_technical_score(usable_history)
    except TechnicalDataError as error:
        raise InsufficientMarketDataError(symbol, str(error)) from error

    market_available = market is not None

    news = None
    news_available = False

    if include_news:
        from src.analysis.news_analysis import calculate_news_score

        news = calculate_news_score(symbol)
        news_available = bool(news and news.get("available") and news.get("news_score") is not None)

    total_score = (
        fundamental["fundamental_score"]
        +
        technical["technical_score"]
    )
    max_score = 50

    if market_available:
        total_score += market["market_score"]
        max_score += 10

    if news_available:
        total_score += news["news_score"]
        max_score += 20

    partial = (not market_available) or (include_news and not news_available)

    logger.info(
        "Investment score for %s: fundamental=%s technical=%s market=%s news=%s total=%s/%s partial=%s",
        symbol,
        fundamental["fundamental_score"],
        technical["technical_score"],
        None if market is None else market["market_score"],
        None if news is None else news.get("news_score"),
        total_score,
        max_score,
        partial,
    )

    return {
        "symbol": symbol,
        "fundamental": fundamental,
        "technical": technical,
        "market": market,
        "news": news,
        "total_score": total_score,
        "max_score": max_score,
        "partial": partial,
    }


if __name__ == "__main__":
    from src.logging_setup import setup_logging
    from src.analysis.market_analysis import load_shared_market_score

    setup_logging()

    market, warnings = load_shared_market_score()

    for warning in warnings:
        print(warning)

    result = calculate_investment_score("AAPL", market=market)

    print(result)
