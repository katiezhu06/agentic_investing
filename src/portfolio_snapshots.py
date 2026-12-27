"""Capture one account-value observation near the midpoint of each NYSE session."""

import logging
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import exchange_calendars
from filelock import Timeout

from config import get_settings
from src.data.portfolio_data import load_portfolio_summary
from src.storage import analysis_lock, list_portfolio_snapshots, save_portfolio_snapshot


logger = logging.getLogger(__name__)
MARKET_TIMEZONE = ZoneInfo("America/New_York")
CAPTURE_GRACE = timedelta(minutes=15)


def market_date(now):
    """Dates in the dashboard and one-per-session storage use New York time."""
    return now.astimezone(MARKET_TIMEZONE).date()


def session_midpoint(now):
    day = market_date(now)
    calendar = exchange_calendars.get_calendar("XNYS")
    if not calendar.is_session(day.isoformat()):
        return None

    opens = calendar.session_open(day.isoformat()).to_pydatetime()
    closes = calendar.session_close(day.isoformat()).to_pydatetime()
    return opens + (closes - opens) / 2


def snapshot_history(account):
    """Expose dashboard chart fields only, never the saved account identifier."""
    points = {}
    if account:
        for record in list_portfolio_snapshots():
            snapshot = record.get("snapshot") or {}
            day = snapshot.get("session_date")
            if snapshot.get("account") == account and day:
                points[day] = {
                    "session_date": day,
                    "captured_at": record["captured_at"],
                    "total_value": snapshot["total_value"],
                    "currency": snapshot["currency"],
                }
    return [points[day] for day in sorted(points)]


def capture_due_snapshot(*, now=None):
    """Capture only inside the midpoint window; never backfill a missed session."""
    now = datetime.now(timezone.utc) if now is None else now
    settings = get_settings()
    account = settings.robinhood_account_number
    if not account or not settings.dry_run or settings.live_trading:
        return False

    midpoint = session_midpoint(now)
    if midpoint is None or not midpoint <= now < midpoint + CAPTURE_GRACE:
        return False

    day = market_date(now).isoformat()
    try:
        with analysis_lock():
            if any(point["session_date"] == day for point in snapshot_history(account)):
                return False
            summary = load_portfolio_summary()
            save_portfolio_snapshot({
                "account": account,
                "session_date": day,
                "currency": summary["currency"],
                "total_value": str(summary["total_value"]),
            })
    except Timeout:
        logger.debug("Skipping midpoint snapshot: analysis lock is busy")
        return False

    logger.info("Captured midpoint portfolio value for %s", day)
    return True
