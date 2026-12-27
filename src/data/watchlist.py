import logging

from src.data.robinhood_client import RobinhoodClient


logger = logging.getLogger(__name__)

STOCK_OBJECT_TYPES = {"instrument", "tokenized_stock"}


def get_watchlist():
    """
    Return stock symbols from the user's Robinhood watchlists.

    Add or remove tickers in Robinhood. This project does not keep a local list.
    Crypto, options, futures, and indexes are skipped because the current
    scoring pipeline is for stocks and ETFs.
    """

    client = RobinhoodClient()
    watchlists = client.get_watchlists()
    symbols = []

    for watchlist in watchlists:
        list_id = watchlist.get("id")
        list_name = watchlist.get("display_name") or list_id
        allowed_types = set(watchlist.get("allowed_object_types") or [])

        if allowed_types and allowed_types.isdisjoint(STOCK_OBJECT_TYPES):
            logger.info("Skipping non-stock watchlist %s", list_name)
            continue

        if not list_id:
            logger.error("Robinhood watchlist is missing an id")
            raise RuntimeError("Robinhood watchlist is missing an id")

        items = client.get_watchlist_items(list_id)
        logger.info("Loaded %s items from Robinhood watchlist %s", len(items), list_name)

        for item in items:
            object_type = item.get("object_type")
            symbol = item.get("symbol")

            if object_type not in STOCK_OBJECT_TYPES or not symbol:
                continue

            symbol = str(symbol).strip().upper()
            if symbol not in symbols:
                symbols.append(symbol)

    if not symbols:
        logger.error("Robinhood watchlists contain no stock symbols")
        raise ValueError("Robinhood watchlists contain no stock symbols")

    logger.info("Loaded %s stock symbols from Robinhood: %s", len(symbols), symbols)
    return symbols


if __name__ == "__main__":
    from src.logging_setup import setup_logging

    setup_logging()
    print(get_watchlist())
