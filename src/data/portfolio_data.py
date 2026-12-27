import csv
from decimal import Decimal, InvalidOperation


def load_holdings(path):
    """Read holdings keyed by symbol, with market values stored as Decimals."""
    holdings = {}
    with open(path, newline="", encoding="utf-8-sig") as file:
        rows = csv.DictReader(file)
        required_columns = {"symbol", "sector", "market_value"}
        if not required_columns.issubset(rows.fieldnames or []):
            raise ValueError("Holdings CSV must include symbol, sector, and market_value.")

        for row in rows:
            symbol = (row["symbol"] or "").strip().upper()
            sector = (row["sector"] or "").strip()
            if not symbol or not sector:
                raise ValueError(f"CSV line {rows.line_num}: symbol and sector are required.")
            if symbol in holdings:
                raise ValueError(f"CSV line {rows.line_num}: duplicate symbol {symbol}.")

            try:
                market_value = Decimal((row["market_value"] or "").strip())
            except InvalidOperation:
                raise ValueError(f"{symbol}: market_value must be a number.") from None
            if not market_value.is_finite() or market_value < 0:
                raise ValueError(f"{symbol}: market_value must be finite and non-negative.")

            holdings[symbol] = {"sector": sector, "market_value": market_value}

    if "CASH" not in holdings:
        raise ValueError("Holdings CSV must contain one CASH row.")

    return holdings
