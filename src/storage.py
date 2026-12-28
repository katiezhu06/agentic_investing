import json
import logging
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile

from filelock import FileLock

from config import get_settings


logger = logging.getLogger(__name__)
SCHEDULED_MAX_ATTEMPTS = 3


def _utc_now():
    return datetime.now(timezone.utc).isoformat()


def _ensure_data_dir():
    settings = get_settings()
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    return settings.data_dir


def get_runs_path():
    return _ensure_data_dir() / "runs.json"


def get_snapshots_path():
    return _ensure_data_dir() / "portfolio_snapshots.json"


def _storage_lock():
    # Separate CLI processes must share the same lock for each data directory.
    return FileLock(str(_ensure_data_dir() / ".history.lock"), timeout=30)


def analysis_lock():
    """Prevent manual and scheduled analysis from overlapping."""
    return FileLock(str(_ensure_data_dir() / ".analysis.lock"), timeout=0)


def _read_json(path, default):
    if not path.exists():
        return default

    with path.open("r", encoding="utf-8") as file:
        # Older runs could contain NaN or Infinity. Read them as unavailable,
        # so the next valid write can preserve the run and emit standard JSON.
        return json.load(file, parse_constant=lambda _: None)


def _write_json(path, payload):
    temp_path = None
    try:
        with NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=path.parent, suffix=".tmp", delete=False
        ) as file:
            temp_path = Path(file.name)
            json.dump(payload, file, indent=2, allow_nan=False)
            file.write("\n")

        # If replacement fails, leave the last good JSON file intact.
        for attempt in range(5):
            try:
                temp_path.replace(path)
                return
            except PermissionError:
                if attempt == 4:
                    raise
                time.sleep(0.05)
    finally:
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)


def _empty_store():
    return {
        "next_id": 1,
        "runs": [],
    }


def _init_store():
    runs_path = get_runs_path()
    snapshots_path = get_snapshots_path()

    if not runs_path.exists():
        _write_json(runs_path, _empty_store())
        logger.info("Created run store at %s", runs_path)

    if not snapshots_path.exists():
        _write_json(snapshots_path, {"snapshots": []})
        logger.info("Created portfolio snapshot store at %s", snapshots_path)


def init_store():
    with _storage_lock():
        _init_store()


def _load_store():
    _init_store()
    store = _read_json(get_runs_path(), _empty_store())

    if "runs" not in store:
        store["runs"] = []

    if "next_id" not in store:
        store["next_id"] = (max((run["id"] for run in store["runs"]), default=0) + 1)

    return store


@contextmanager
def _edit_store():
    # Keep the lock across both the read and the write, not just replacement.
    with _storage_lock():
        store = _load_store()
        yield store
        _write_json(get_runs_path(), store)


def _find_run(store, run_id):
    for run in store["runs"]:
        if run["id"] == run_id:
            return run

    return None


def _latest_scheduled_run(store, day):
    # A recovery records the interrupted attempt and its replacement together.
    # Only the newest attempt determines whether the date is finished.
    date_key = day.isoformat()
    return next(
        (run for run in reversed(store.get("runs", [])) if run.get("scheduled_date") == date_key),
        None,
    )


def _scheduled_attempt_count(store, day):
    date_key = day.isoformat()
    return sum(1 for run in store.get("runs", []) if run.get("scheduled_date") == date_key)


def _scheduled_date_is_done(store, day):
    previous = _latest_scheduled_run(store, day)
    if previous is None:
        return False
    if previous["status"] == "success":
        return True
    return (
        previous["status"] == "failed"
        and _scheduled_attempt_count(store, day) >= SCHEDULED_MAX_ATTEMPTS
    )


def has_scheduled_run(day, *, finished_only=False):
    with _storage_lock():
        store = _read_json(get_runs_path(), _empty_store())
        if finished_only:
            return _scheduled_date_is_done(store, day)
        return _latest_scheduled_run(store, day) is not None


def scheduled_date_is_done(day):
    """True when the date already succeeded or used all scheduled attempts."""
    with _storage_lock():
        return _scheduled_date_is_done(_read_json(get_runs_path(), _empty_store()), day)


def start_run(trigger_source="manual", *, scheduled_date=None):
    """Called under the analysis lock, so any previous running attempt is stale."""
    with _edit_store() as store:
        if scheduled_date is not None:
            previous = _latest_scheduled_run(store, scheduled_date)
            if previous is not None:
                if previous["status"] == "running":
                    previous["status"] = "failed"
                    previous["finished_at"] = _utc_now()
                    previous["error"] = "Scheduled analysis interrupted before completion."
                    logger.warning("Recovering interrupted scheduled run %s", previous["id"])
                if _scheduled_date_is_done(store, scheduled_date):
                    return None

        run_id = store["next_id"]
        store["next_id"] = run_id + 1
        run = {
            "id": run_id,
            "started_at": _utc_now(),
            "finished_at": None,
            "status": "running",
            "trigger_source": trigger_source,
            "watchlist": [],
            "market_snapshot": None,
            "error": None,
            "scores": [],
        }
        if scheduled_date is not None:
            run["scheduled_date"] = scheduled_date.isoformat()
        store["runs"].append(run)
    logger.info("Started run %s from %s", run_id, trigger_source)
    return run_id


def save_run_success(run_id, watchlist, results, *, skipped=None):
    with _edit_store() as store:
        run = _find_run(store, run_id)

        if run is None:
            raise ValueError(f"Run {run_id} was not found")

        run["skipped"] = dict(skipped or {})
        run["finished_at"] = _utc_now()
        run["status"] = "success"
        run["watchlist"] = list(watchlist)
        run["market_snapshot"] = results[0]["market"] if results else None
        run["error"] = None
        run["scores"] = [
            {
                "symbol": result["symbol"],
                "total_score": result["total_score"],
                "max_score": result.get("max_score"),
                "partial": result.get("partial", False),
                "fundamental": result["fundamental"],
                "technical": result["technical"],
                "market": result["market"],
                "news": result.get("news"),
            }
            for result in results
        ]
    logger.info("Saved successful run %s with %s scores", run_id, len(results))
    return run


def save_run_failure(run_id, error, watchlist=None, *, skipped=None):
    with _edit_store() as store:
        run = _find_run(store, run_id)

        if run is None:
            raise ValueError(f"Run {run_id} was not found")

        run["skipped"] = dict(skipped or {})
        run["finished_at"] = _utc_now()
        run["status"] = "failed"
        run["error"] = str(error)

        if watchlist is not None:
            run["watchlist"] = list(watchlist)
    logger.info("Saved failed run %s", run_id)
    return run


def save_portfolio_snapshot(snapshot, run_id=None):
    with _storage_lock():
        _init_store()
        path = get_snapshots_path()
        payload = _read_json(path, {"snapshots": []})
        payload.setdefault("snapshots", []).append(
            {
                "run_id": run_id,
                "captured_at": _utc_now(),
                "snapshot": snapshot,
            }
        )
        _write_json(path, payload)
    logger.info("Saved portfolio snapshot for run %s", run_id)


def get_run(run_id):
    with _storage_lock():
        return _find_run(_load_store(), run_id)


def get_latest_run():
    with _storage_lock():
        runs = _load_store()["runs"]
        return runs[-1] if runs else None


def list_runs():
    """Read history without creating a store; writes replace the file atomically."""
    data = _read_json(get_settings().data_dir / "runs.json", _empty_store())
    return data["runs"]


def list_portfolio_snapshots():
    """Read saved snapshots without creating a store."""
    data = _read_json(get_settings().data_dir / "portfolio_snapshots.json", {"snapshots": []})
    return data["snapshots"]
