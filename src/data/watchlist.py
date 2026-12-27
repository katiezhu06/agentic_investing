import logging

from src.data.robinhood_client import RobinhoodClient


logger = logging.getLogger(__name__)

STOCK_OBJECT_TYPES = {"instrument", "tokenized_stock"}


def get_watchlist_entries(*, client=None):
    """Return unique stock and ETF watchlist entries with names when available."""
    client = client if client is not None else RobinhoodClient()
    watchlists = client.get_watchlists()
    entries = {}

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
            if not symbol:
                continue
            name = item.get("display_name") or item.get("name")
            name = name.strip() if isinstance(name, str) else None
            if symbol not in entries or (not entries[symbol]["name"] and name):
                entries[symbol] = {"symbol": symbol, "name": name or None}

    return list(entries.values())


def get_watchlist():
    """Return symbols for the existing watchlist scorer."""
    symbols = [entry["symbol"] for entry in get_watchlist_entries()]
    if not symbols:
        logger.error("Robinhood watchlists contain no stock symbols")
        raise ValueError("Robinhood watchlists contain no stock symbols")

    logger.info("Loaded %s stock symbols from Robinhood: %s", len(symbols), symbols)
    return symbols


if __name__ == "__main__":
    from src.logging_setup import setup_logging

    setup_logging()
    print(get_watchlist())
