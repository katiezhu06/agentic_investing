from src.data.watchlist import get_watchlist
from src.analysis.investment_score import (
    InsufficientMarketDataError,
    calculate_investment_score,
)
from src.analysis.market_analysis import load_shared_market_score


def format_score_table(results):
    headers = [
        "Ticker",
        "Fundamental (/30)",
        "Technical (/20)",
        "Market (/10)",
        "Total",
    ]

    rows = [headers]

    for result in results:
        fundamental = result["fundamental"]["fundamental_score"]
        technical = result["technical"]["technical_score"]

        if result["partial"] or result["market"] is None:
            market = "N/A"
            total = f"{result['total_score']}/50 (partial)"
        else:
            market = str(result["market"]["market_score"])
            total = f"{result['total_score']}/60"

        rows.append(
            [
                result["symbol"],
                str(fundamental),
                str(technical),
                market,
                total,
            ]
        )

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


def run_watchlist(watchlist=None):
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
            result = calculate_investment_score(stock, market=market)
        except InsufficientMarketDataError as error:
            print(f"Skipping {error.symbol}: {error.reason}")
            continue

        results.append(result)

    if results:
        print()
        print(format_score_table(results))

    return results


if __name__ == "__main__":
    run_watchlist()
