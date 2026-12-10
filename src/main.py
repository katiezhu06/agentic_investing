import argparse

from src.data.watchlist import get_watchlist
from src.analysis.investment_score import (
    InsufficientMarketDataError,
    calculate_investment_score,
)
from src.analysis.market_analysis import load_shared_market_score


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


def run_watchlist(watchlist=None, include_news=False):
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

    results = []

    for stock in watchlist:

        print("--------------------------------")
        print("Checking:", stock)

        try:
            result = calculate_investment_score(
                stock,
                market=market,
                include_news=include_news,
            )
        except InsufficientMarketDataError as error:
            print(f"Skipping {error.symbol}: {error.reason}")
            continue

        news = result.get("news")

        if include_news and news and not news.get("available"):
            reason = news.get("reason") or news.get("status")
            print(f"News unavailable for {stock}: {reason}")

        results.append(result)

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


if __name__ == "__main__":
    args = parse_args()
    run_watchlist(include_news=args.news)
