import argparse
import logging
import sys

from filelock import Timeout

from config import get_settings
from src.analysis.investment_score import (
    InsufficientMarketDataError,
    calculate_investment_score,
)
from src.analysis.market_analysis import load_shared_market_score
from src.data.watchlist import get_watchlist
from src.logging_setup import setup_logging
from src.storage import analysis_lock, save_run_failure, save_run_success, start_run


logger = logging.getLogger(__name__)


def format_score_table(results, include_news=False):
    headers = [
        "Ticker",
        "Fundamental (/30)",
        "Technical (/20)",
        "Market (/10)",
    ]

    if include_news:
        headers.append("News (/20)")

    headers.append("Total")

    rows = [headers]

    for result in results:
        fundamental = result["fundamental"]["fundamental_score"]
        technical = result["technical"]["technical_score"]

        if result["market"] is None:
            market = "N/A"
        else:
            market = str(result["market"]["market_score"])

        total = f"{result['total_score']}/{result['max_score']}"

        if result["partial"]:
            total += " (partial)"

        row = [
            result["symbol"],
            str(fundamental),
            str(technical),
            market,
        ]

        if include_news:
            news = result.get("news")

            if news and news.get("news_score") is not None:
                row.append(str(news["news_score"]))
            else:
                row.append("N/A")

        row.append(total)
        rows.append(row)

    widths = [
        max(len(row[column]) for row in rows)
        for column in range(len(headers))
    ]

    lines = []

    for row in rows:
        padded = [
            row[column].ljust(widths[column])
            for column in range(len(headers))
        ]
        lines.append("  ".join(padded))

    return "\n".join(lines)


def run_watchlist(watchlist=None, include_news=False, *, skipped=None):
    """
    Score each ticker on the watchlist.

    Tickers with missing or insufficient stock data are skipped.
    Benchmark data is fetched once and reused; if it is unavailable,
    tickers still get a partial fundamental + technical total.
    """

    if watchlist is None:
        watchlist = get_watchlist()

    market, warnings = load_shared_market_score()

    for warning in warnings:
        print(warning)
        logger.warning(warning)

    results = []

    for stock in watchlist:
        print("--------------------------------")
        print("Checking:", stock)
        logger.info("Checking %s", stock)

        try:
            result = calculate_investment_score(
                stock,
                market=market,
                include_news=include_news,
            )
        except InsufficientMarketDataError as error:
            if skipped is not None:
                skipped[error.symbol] = error.reason
            print(f"Skipping {error.symbol}: {error.reason}")
            logger.warning("Skipping %s: %s", error.symbol, error.reason)
            continue

        news = result.get("news")

        if include_news and news and not news.get("available"):
            reason = news.get("reason") or news.get("status")
            print(f"News unavailable for {stock}: {reason}")
            logger.warning("News unavailable for %s: %s", stock, reason)

        results.append(result)
        logger.info("Finished %s", stock)

    if results:
        print()
        print(format_score_table(results, include_news=include_news))

    return results


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="Score the current watchlist.",
    )
    parser.add_argument(
        "--news",
        action="store_true",
        help="Include optional Finnhub/FinBERT news scores.",
    )
    return parser.parse_args(argv)


def run_analysis(trigger_source="manual", include_news=False, *, scheduled_date=None):
    setup_logging()
    lock = analysis_lock()
    try:
        lock.acquire()
    except Timeout:
        logger.warning("Skipping %s run: an analysis is already running", trigger_source)
        return None

    try:
        return _run_analysis(trigger_source, include_news, scheduled_date)
    finally:
        lock.release()


def _run_analysis(trigger_source, include_news, scheduled_date):
    settings = get_settings()
    logger.info("Starting investment analysis")
    logger.info(
        "Config: watchlist_source=robinhood dry_run=%s live_trading=%s run_time=%s timezone=%s include_news=%s",
        settings.dry_run,
        settings.live_trading,
        settings.run_time,
        settings.timezone,
        include_news,
    )

    run_id = start_run(trigger_source, scheduled_date=scheduled_date)
    if run_id is None:
        logger.info("Skipping scheduled run: %s has no remaining attempts", scheduled_date)
        return None
    watchlist = None
    skipped = {}

    try:
        watchlist = get_watchlist()
        results = run_watchlist(watchlist, include_news=include_news, skipped=skipped)

        if not results:
            raise ValueError("No tickers could be scored")

        run_record = save_run_success(run_id, watchlist, results, skipped=skipped)
        logger.info("Analysis complete for %s symbols", len(results))
        return run_record
    except Exception as exc:
        run_record = save_run_failure(run_id, exc, watchlist, skipped=skipped)
        logger.exception("Run %s failed. No results will be produced.", run_id)
        return run_record


def main(trigger_source="manual", include_news=False):
    return run_analysis(trigger_source, include_news=include_news)


if __name__ == "__main__":
    try:
        args = parse_args()
        run_record = main(include_news=args.news)
    except Exception:
        setup_logging()
        logger.exception("Analysis stopped because of an error. No results will be produced.")
        sys.exit(1)

    if run_record is not None and run_record["status"] != "success":
        print("Run failed:", run_record["error"])
        sys.exit(1)
