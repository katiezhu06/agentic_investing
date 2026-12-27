"""One scheduler tick: run today's analysis if it is due, then exit."""

import argparse
import logging
from datetime import datetime, time
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import exchange_calendars

from config import get_settings
from src import main as analysis_cli
from src.logging_setup import setup_logging
from src.portfolio_snapshots import capture_due_snapshot
from src.storage import scheduled_date_is_done


logger = logging.getLogger(__name__)


def _is_market_session(day):
    return exchange_calendars.get_calendar("XNYS").is_session(day.isoformat())


def _skip_reason(local_now, settings):
    if local_now.time() < time.fromisoformat(settings.run_time):
        return "before RUN_TIME"

    if local_now.weekday() >= 5:
        return "weekend" if settings.skip_weekends else None

    if settings.skip_market_holidays and not _is_market_session(local_now.date()):
        return "NYSE closed"

    return None


def run_scheduled(*, now=None, include_news=False, check_only=False):
    """Run today's scheduled analysis, retrying failed attempts up to the cap."""
    settings = get_settings()
    try:
        zone = ZoneInfo(settings.timezone)
    except ZoneInfoNotFoundError as error:
        raise ValueError(f"Unknown TIMEZONE: {settings.timezone!r}") from error

    if now is not None and (now.tzinfo is None or now.utcoffset() is None):
        raise ValueError("now must include a timezone")
    local_now = datetime.now(zone) if now is None else now.astimezone(zone)
    day = local_now.date()

    # Success or three failed attempts are quiet on later ticks. The shared
    # run guard still rechecks history under lock before starting analysis.
    if not check_only and local_now.time() >= time.fromisoformat(settings.run_time):
        if scheduled_date_is_done(day):
            return None

    reason = _skip_reason(local_now, settings)
    if check_only:
        status = f"not due ({reason})" if reason else "due by time and market calendar"
        print(f"{local_now:%Y-%m-%d %H:%M %Z}: {status}; configured run time {settings.run_time}")
        return None

    if reason is not None:
        logger.debug("Skipping scheduled analysis for %s: %s", day, reason)
        return None

    setup_logging(log_date=day)
    return analysis_cli.run_analysis("schedule", include_news=include_news, scheduled_date=day)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check timing without scoring or saving a run")
    parser.add_argument("--news", action="store_true", help="Include optional news scoring")
    parser.add_argument(
        "--portfolio-snapshot", action="store_true",
        help="Also capture the account value near the NYSE session midpoint",
    )
    args = parser.parse_args(argv)
    snapshot_failed = False
    try:
        if not args.check:
            setup_logging()
            if args.portfolio_snapshot:
                try:
                    capture_due_snapshot()
                except Exception as error:
                    snapshot_failed = True
                    logger.warning("Midpoint snapshot unavailable (%s)", type(error).__name__)
        result = run_scheduled(include_news=args.news, check_only=args.check)
    except Exception:
        logger.exception("Scheduled analysis stopped before returning a run record")
        return 1
    return int(snapshot_failed or (result is not None and result["status"] != "success"))


if __name__ == "__main__":
    raise SystemExit(main())
