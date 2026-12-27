import argparse
import csv
from decimal import Decimal, InvalidOperation

from src.data.portfolio_data import load_holdings


def calculate_portfolio_weights(portfolio):
    total_value = sum(portfolio.values())

    weights = {}

    for symbol, value in portfolio.items():
        weights[symbol] = value / total_value

    return weights


def _weight_snapshot(holdings, ticker, sector):
    values = {symbol: holding["market_value"] for symbol, holding in holdings.items()}
    weights = calculate_portfolio_weights(values)
    return {
        "stock_weight": weights[ticker],
        "sector_weight": sum(
            weight
            for symbol, weight in weights.items()
            if symbol != "CASH" and holdings[symbol]["sector"] == sector
        ),
        "cash_weight": weights["CASH"],
        "total_value": sum(values.values()),
    }


def simulate_purchase(holdings, ticker, amount):
    """Reallocate existing cash to a held stock without changing the input."""
    ticker = ticker.strip().upper()
    if ticker == "CASH" or ticker not in holdings:
        raise ValueError(f"{ticker!r} is not a stock ticker in the portfolio.")

    try:
        amount = Decimal(str(amount))
    except InvalidOperation:
        raise ValueError("Purchase amount must be a positive number.") from None
    if not amount.is_finite() or amount <= 0:
        raise ValueError("Purchase amount must be a positive number.")

    cash = holdings["CASH"]["market_value"]
    if amount > cash:
        raise ValueError(f"Insufficient cash: requested {amount:,.2f}, available {cash:,.2f}.")

    sector = holdings[ticker]["sector"]
    updated = {symbol: holding.copy() for symbol, holding in holdings.items()}
    updated["CASH"]["market_value"] -= amount
    updated[ticker]["market_value"] += amount

    return {
        "ticker": ticker,
        "sector": sector,
        "before": _weight_snapshot(holdings, ticker, sector),
        "after": _weight_snapshot(updated, ticker, sector),
        "holdings_after": updated,
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description="Simulate a purchase using portfolio cash.")
    parser.add_argument("--holdings", required=True, help="Path to the holdings CSV")
    parser.add_argument("--ticker", required=True, help="A stock already in the portfolio")
    parser.add_argument("--amount", required=True, help="Amount to spend from cash")
    args = parser.parse_args(argv)

    try:
        holdings = load_holdings(args.holdings)
        result = simulate_purchase(holdings, args.ticker, args.amount)
    except (OSError, ValueError, csv.Error) as error:
        parser.error(str(error))

    before, after = result["before"], result["after"]
    rows = (
        (result["ticker"], "stock_weight"),
        (result["sector"], "sector_weight"),
        ("Cash", "cash_weight"),
    )
    heading = "Holding / sector"
    width = max(len(heading), *(len(label) for label, _ in rows))
    print(f"{heading:<{width}}  {'Before':>7}  {'After':>7}")
    for label, key in rows:
        print(f"{label:<{width}}  {before[key]:>7.1%}  {after[key]:>7.1%}")
    print(f"\nPortfolio value (unchanged): {after['total_value']:,.2f}")


if __name__ == "__main__":
    main()