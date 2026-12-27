"""Read a single explicitly selected Robinhood portfolio without placing orders."""

import argparse
import logging
from decimal import Decimal, InvalidOperation

from requests import RequestException

from config import get_settings
from src.data.robinhood_client import RobinhoodClient


logger = logging.getLogger(__name__)


def _decimal(value, field, *, optional=False):
    if optional and value is None:
        return None
    try:
        number = Decimal(str(value))
    except InvalidOperation:
        raise ValueError(f"Invalid portfolio field: {field}") from None
    if not number.is_finite():
        raise ValueError(f"Invalid portfolio field: {field}")
    return number


def _account_summary(client):
    settings = get_settings()
    if not settings.dry_run or settings.live_trading:
        raise ValueError("Portfolio inspection requires DRY_RUN=true and LIVE_TRADING=false.")
    account = settings.robinhood_account_number
    if not account:
        raise ValueError("Set ROBINHOOD_ACCOUNT_NUMBER in your local .env before reading holdings.")

    accounts = client.get_accounts()
    if not any(isinstance(row, dict) and row.get("account_number") == account for row in accounts):
        raise ValueError("The configured account was not found in the signed-in Robinhood accounts.")

    summary = client.get_portfolio(account)
    buying_power = summary.get("buying_power")
    if buying_power is not None and not isinstance(buying_power, dict):
        raise ValueError("Invalid Robinhood buying power response")
    currency = summary.get("currency")
    if not isinstance(currency, str) or not currency.strip():
        raise ValueError("Missing portfolio currency")
    portfolio = {
        "currency": currency,
        "cash": _decimal(summary["cash"], "cash"),
        "buying_power": _decimal((buying_power or {}).get("buying_power"), "buying_power", optional=True),
        "buying_power_currency": (buying_power or {}).get("display_currency") or currency,
        "total_value": _decimal(summary["total_value"], "total_value"),
        "positions": [],
    }
    return account, portfolio


def load_portfolio_summary(*, client=None):
    """Read account totals without looking up positions or quotes."""
    _, portfolio = _account_summary(client if client is not None else RobinhoodClient())
    return portfolio


def load_portfolio(*, client=None, include_quotes=True):
    """Return cash and equity holdings for a locally configured account."""
    client = client if client is not None else RobinhoodClient()
    account, portfolio = _account_summary(client)

    positions = portfolio["positions"]
    for row in client.get_equity_positions(account):
        if not isinstance(row, dict):
            raise ValueError("Invalid Robinhood equity position")
        quantity = _decimal(row.get("quantity"), "quantity")
        if quantity == 0:
            continue
        symbol = row.get("symbol")
        if not isinstance(symbol, str) or not symbol.strip():
            raise ValueError("Missing symbol for an open equity position")
        positions.append({
            "symbol": symbol.strip().upper(),
            "quantity": quantity,
            "average_cost": _decimal(row.get("average_buy_price"), "average_buy_price", optional=True),
        })
        name = row.get("name") or row.get("display_name")
        if isinstance(name, str) and name.strip():
            positions[-1]["name"] = name.strip()

    if not include_quotes:
        return portfolio

    symbols = list(dict.fromkeys(position["symbol"] for position in positions))
    quotes = client.get_equity_quotes(symbols) if symbols else {}
    invalid_prices = 0
    for position in positions:
        quote = quotes.get(position["symbol"], {})
        try:
            price = _decimal(quote.get("last_trade_price"), "last_trade_price", optional=True)
        except ValueError:
            # A bad quote should not hide a valid holding or balance.
            invalid_prices += 1
            price = None
        position["last_trade_price"] = price
        position["market_value"] = price * position["quantity"] if price is not None else None
    if invalid_prices:
        logger.warning("Robinhood returned an invalid price for %d positions", invalid_prices)
    return portfolio


def main(argv=None):
    parser = argparse.ArgumentParser(description="Check a read-only Robinhood portfolio connection.")
    parser.add_argument("--details", action="store_true", help="Print private balances and equity holdings locally")
    args = parser.parse_args(argv)
    try:
        portfolio = load_portfolio()
    except RequestException:
        parser.exit(1, "Portfolio unavailable: Robinhood connection failed.\n")
    except (ValueError, RuntimeError) as error:
        parser.exit(1, f"Portfolio unavailable: {error}\n")

    positions = portfolio["positions"]
    missing = sum(row["market_value"] is None for row in positions)
    print(f"Equity positions: {len(positions)}. Missing quotes: {missing}.")
    if args.details:
        currency = portfolio["currency"]
        print(f"Portfolio value: {portfolio['total_value']:,.2f} {currency}")
        print(f"Cash: {portfolio['cash']:,.2f} {currency}")
        power = portfolio["buying_power"]
        if power is None:
            print("Buying power: N/A")
        else:
            print(f"Buying power: {power:,.2f} {portfolio['buying_power_currency']}")
        print("Symbol  Quantity  Average cost (USD)  Last regular trade (USD)  Estimated value (USD)")
        for row in positions:
            values = [row["average_cost"], row["last_trade_price"], row["market_value"]]
            amounts = ["N/A" if value is None else f"{value:,.2f}" for value in values]
            print(row["symbol"], row["quantity"], *amounts, sep="  ")


if __name__ == "__main__":
    main()
