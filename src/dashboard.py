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
BASE_COMPONENTS = (("fundamental", 30), ("technical", 20), ("market", 10))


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
        watched = None
        warnings.append("Robinhood watchlist is unavailable.")

    watch_by_symbol = {item["symbol"]: item["name"] for item in (watched or [])}
    watched_symbols = set(watch_by_symbol)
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

    today = market_date(datetime.now(timezone.utc))
    run = _latest_run_on(today)
    scored = {score["symbol"] for score in ((run or {}).get("scores") or [])}
    attempted = set((run or {}).get("watchlist") or []) | scored
    rows = []
    for symbol in symbols:
        quote = quotes.get(symbol, {})
        stamp = _timestamp(quote.get("last_trade_at")) or _timestamp(quote.get("updated_at"))
        name = watch_by_symbol[symbol] or quote.get("name")
        rows.append({
            "symbol": symbol,
            "watched": symbol in watched_symbols if watched is not None else None,
            "held": symbol in quantities if holdings is not None else None,
            "scored": symbol in scored,
            "in_run": symbol in attempted,
            "name": name if isinstance(name, str) else None,
            # Unknown holdings aren't the same as a confirmed zero-share position.
            "shares": str(quantities.get(symbol, 0)) if holdings is not None else None,
            "price": _price(quote.get("last_trade_price")),
            "quote_time": stamp.isoformat() if stamp is not None else None,
        })
    if any(row["price"] is None for row in rows):
        warnings.append("One or more latest prices are unavailable.")

    data = _dashboard(history, holdings, rows, warnings)
    data["session_date"] = today.isoformat()
    data["analysis_status"] = run["status"] if run else None
    return data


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


def _valid_points(value, maximum):
    return type(value) in (int, float) and 0 <= value <= maximum


def _validate_total(score, total):
    """Check the saved denominator and optional news against the component sum."""
    maximum = score.get("max_score")
    if maximum not in (60, 80):
        return "The saved maximum must be 60, or 80 with news."
    news = score.get("news")
    points = news.get("news_score") if isinstance(news, dict) else None
    if maximum == 80:
        if not _valid_points(points, 20):
            return "The saved total includes news but its points are missing or invalid."
        total += points
    elif points is not None:
        return "The saved news points conflict with the 60-point maximum."
    saved = score.get("total_score")
    if not _valid_points(saved, maximum) or saved != total:
        return "The saved total does not match the component scores."
    return None


def _component_summary(gaps):
    gap = max(gaps.values())
    if gap == 0:
        return "all three components earned full points."
    drivers = " and ".join(name for name, points in gaps.items() if points == gap)
    unit = "point" if gap == 1 else "points"
    return f"largest gap to full marks: {drivers} ({gap:g} {unit})."


def score_view(score):
    """Use the same validated points for ranking, the explanation and the label."""
    parts = []
    gaps = {}
    total = 0
    for name, maximum in BASE_COMPONENTS:
        component = score.get(name)
        value = component.get(f"{name}_score") if isinstance(component, dict) else None
        if _valid_points(value, maximum):
            parts.append(f"{name.title()} {value:g}/{maximum}")
            gaps[name] = maximum - value
            total += value
        else:
            parts.append(f"{name.title()} unavailable")

    summary = ", ".join(parts)
    if len(gaps) != len(BASE_COMPONENTS):
        problem = "A complete base score requires valid fundamental, technical and market points."
    else:
        problem = _validate_total(score, total)
    if problem:
        return {
            **score,
            "base_score": None,
            "summary": f"{summary}. {problem}",
            "suggestion": {"label": "Insufficient data", "reason": problem},
        }
    return {
        **score,
        "base_score": total,
        "summary": f"{summary} — {_component_summary(gaps)}",
        "suggestion": _suggestion_for_total(total),
    }


def _suggestion_for_total(total):
    ratio = total / 60
    if ratio >= BUY_THRESHOLD:
        label = "Buy"
        threshold = "at or above 80%"
    elif ratio < SELL_THRESHOLD:
        label = "Sell"
        threshold = "below 40%"
    else:
        label = "Hold"
        threshold = "between 40% and 80% (exclusive of 80%)"
    return {"label": label, "reason": f"Base score {total}/60 is {ratio:.0%}, {threshold} under the score rule."}


def _run_date(run):
    session = run.get("scheduled_date")
    if session:
        try:
            return date.fromisoformat(session)
        except ValueError:
            pass
    stamp = _timestamp(run.get("started_at"))
    return market_date(stamp) if stamp is not None else None


def _previous_scores(run, history, symbols):
    """Walk older runs once, stopping at the first valid base score per symbol."""
    remaining = set(symbols)
    previous = {}
    current_time = _timestamp(run.get("started_at"))
    session = _run_date(run)
    for older in reversed(history):
        if not remaining:
            break
        if older["id"] >= run["id"] or older.get("status") != "success":
            continue
        stamp = _timestamp(older.get("started_at"))
        day = _run_date(older)
        if day is None or (session and day > session) or (stamp and current_time and stamp > current_time):
            continue
        for saved in older.get("scores") or []:
            symbol = saved["symbol"]
            if symbol not in remaining:
                continue
            checked = score_view(saved)
            if checked["base_score"] is not None:
                previous[symbol] = (older["id"], day.isoformat(), checked)
                remaining.remove(symbol)
    return previous


def _scores_with_changes(run, history):
    rows = [score_view(score) for score in run.get("scores") or []]
    complete = {row["symbol"] for row in rows if row["base_score"] is not None}
    previous = _previous_scores(run, history, complete)
    for row in rows:
        row["comparison"] = None
        if row["base_score"] is None or row["symbol"] not in previous:
            continue
        previous_id, day, prior = previous[row["symbol"]]
        changes = {}
        for name, _ in BASE_COMPONENTS:
            field = f"{name}_score"
            changes[name] = row[name][field] - prior[name][field]
        row["comparison"] = {
            "run_id": previous_id,
            "session_date": day,
            "base_score": prior["base_score"],
            "change": row["base_score"] - prior["base_score"],
            "components": changes,
        }
    return sorted(rows, key=lambda row: (row["base_score"] is None, -(row["base_score"] or 0), row["symbol"]))


def _run_view(run, *, history=None):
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
    if history is not None:
        view.update({
            "market_snapshot": run.get("market_snapshot"),
            "error": run.get("error"),
            "skipped": run.get("skipped") or {},
            "scores": _scores_with_changes(run, history),
        })
    return view


def _latest_run_on(day, history=None):
    if history is None:
        history = list_runs()
    return next((run for run in reversed(history) if _run_date(run) == day), None)


def today_analysis(*, now=None):
    today = market_date(now or datetime.now(timezone.utc))
    history = list_runs()
    run = _latest_run_on(today, history)
    return {"session_date": today.isoformat(), "run": _run_view(run, history=history) if run is not None else None}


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
    history = list_runs()
    run = next((run for run in history if run["id"] == run_id), None)
    return _run_view(run, history=history) if run is not None else None
