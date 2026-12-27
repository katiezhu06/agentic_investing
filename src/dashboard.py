"""Read-only dashboard data and reproducible suggestions from saved scores."""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from math import isfinite

from requests import RequestException

from config import get_settings
from src.data.portfolio_data import load_portfolio
from src.data.robinhood_client import RobinhoodClient
from src.data.watchlist import get_watchlist_entries
from src.portfolio_snapshots import market_date, snapshot_history
from src.storage import list_runs


BUY_THRESHOLD = 0.80
SELL_THRESHOLD = 0.40


def _price(value):
    try:
        price = Decimal(str(value))
    except InvalidOperation:
        return None
    return str(price) if price.is_finite() and price > 0 else None


def _timestamp(value):
    if not isinstance(value, str):
        return None
    try:
        stamp = datetime.fromisoformat(value)
    except ValueError:
        return None
    return stamp if stamp.tzinfo is not None else None


def dashboard_data():
    settings = get_settings()
    history = snapshot_history(settings.robinhood_account_number)
    if not settings.dry_run or settings.live_trading:
        return _dashboard(history, None, [], ["Read-only portfolio data is disabled by the current settings."])

    client = RobinhoodClient()
    holdings = None
    warnings = []
    try:
        holdings = load_portfolio(client=client, include_quotes=False)
    except (RequestException, RuntimeError, ValueError):
        warnings.append("Account holdings unavailable. Check your Robinhood sign-in and selected account.")

    try:
        watched = get_watchlist_entries(client=client)
    except (RequestException, RuntimeError, ValueError):
        watched = []
        warnings.append("Robinhood watchlist is unavailable.")

    watch_by_symbol = {item["symbol"]: item["name"] for item in watched}
    quantities = {}
    if holdings is not None:
        for position in holdings["positions"]:
            symbol = position["symbol"]
            quantities[symbol] = quantities.get(symbol, Decimal(0)) + position["quantity"]
            if not watch_by_symbol.get(symbol):
                watch_by_symbol[symbol] = position.get("name")

    symbols = list(watch_by_symbol)
    quotes = {}
    if symbols:
        try:
            quotes = client.get_equity_quotes(symbols)
        except (RequestException, RuntimeError, ValueError):
            pass

    rows = []
    for symbol in symbols:
        quote = quotes.get(symbol, {})
        stamp = _timestamp(quote.get("last_trade_at")) or _timestamp(quote.get("updated_at"))
        name = watch_by_symbol[symbol] or quote.get("name")
        rows.append({
            "symbol": symbol,
            "name": name if isinstance(name, str) else None,
            # Unknown holdings aren't the same as a confirmed zero-share position.
            "shares": str(quantities.get(symbol, 0)) if holdings is not None else None,
            "price": _price(quote.get("last_trade_price")),
            "quote_time": stamp.isoformat() if stamp is not None else None,
        })
    if any(row["price"] is None for row in rows):
        warnings.append("One or more latest prices are unavailable.")

    return _dashboard(history, holdings, rows, warnings)


def _dashboard(history, holdings, rows, warnings):
    portfolio = None
    if holdings is not None:
        portfolio = {"total_value": str(holdings["total_value"]), "currency": holdings["currency"]}
    if history:
        # A change in the account currency can't be compared as a single series.
        currency = portfolio["currency"] if portfolio is not None else history[-1]["currency"]
        history = [point for point in history if point["currency"] == currency]
    return {
        "portfolio": portfolio,
        "history": history,
        "rows": rows,
        "warnings": warnings,
        "as_of": datetime.now(timezone.utc).isoformat(),
    }


def suggestion_for_score(score):
    total, maximum = score.get("total_score"), score.get("max_score")
    if (
        score.get("partial")
        or not isinstance(total, (int, float))
        or not isinstance(maximum, (int, float))
        or not isfinite(maximum)
        or not 0 <= total <= maximum
        or maximum <= 0
    ):
        return {"label": "Insufficient data", "reason": "The saved score is partial or unavailable."}

    ratio = total / maximum
    if ratio >= BUY_THRESHOLD:
        label = "Buy"
        threshold = "at or above 80%"
    elif ratio < SELL_THRESHOLD:
        label = "Sell"
        threshold = "below 40%"
    else:
        label = "Hold"
        threshold = "between 40% and 80% (exclusive of 80%)"
    return {"label": label, "reason": f"{total}/{maximum} is {ratio:.0%}, {threshold} under the score rule."}


def _run_date(run):
    session = run.get("scheduled_date")
    if session:
        try:
            return date.fromisoformat(session)
        except ValueError:
            pass
    stamp = _timestamp(run.get("started_at"))
    return market_date(stamp) if stamp is not None else None


def _run_view(run, *, details=False):
    session = _run_date(run)
    scores = run.get("scores") or []
    symbols = sorted(set((run.get("watchlist") or []) + [score["symbol"] for score in scores]))
    view = {
        key: run.get(key) for key in ("id", "status", "started_at", "finished_at", "trigger_source")
    }
    view.update({
        "session_date": session.isoformat() if session is not None else None,
        "symbols": symbols,
        "scored_count": len(scores),
    })
    if details:
        view.update({
            "market_snapshot": run.get("market_snapshot"),
            "error": run.get("error"),
            "scores": [{**score, "suggestion": suggestion_for_score(score)} for score in scores],
        })
    return view


def today_analysis(*, now=None):
    today = market_date(now or datetime.now(timezone.utc))
    run = next((run for run in reversed(list_runs()) if _run_date(run) == today), None)
    return {"session_date": today.isoformat(), "run": _run_view(run, details=True) if run is not None else None}


def operation_history(days, query, *, now=None):
    today = market_date(now or datetime.now(timezone.utc))
    first = today - timedelta(days=days - 1)
    query = query.strip().casefold()
    matches = []
    for run in reversed(list_runs()):
        session = _run_date(run)
        if session is None or not first <= session <= today:
            continue
        view = _run_view(run)
        if not query or any(query in field.casefold() for field in [view["session_date"], *view["symbols"]]):
            matches.append(view)
    return {"runs": matches}


def operation_detail(run_id):
    run = next((run for run in list_runs() if run["id"] == run_id), None)
    return _run_view(run, details=True) if run is not None else None
