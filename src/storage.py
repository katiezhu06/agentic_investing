import json
import logging
import time
from datetime import datetime, timezone

from config import get_settings


logger = logging.getLogger(__name__)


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


def _read_json(path, default):
    if not path.exists():
        return default

    with path.open("r", encoding="utf-8") as file:
        return json.load(file)


def _write_json(path, payload):
    temp_path = path.with_suffix(path.suffix + ".tmp")

    with temp_path.open("w", encoding="utf-8") as file:
        json.dump(payload, file, indent=2)
        file.write("\n")

    last_error = None

    for _ in range(5):
        try:
            temp_path.replace(path)
            return
        except PermissionError as exc:
            last_error = exc
            time.sleep(0.05)

    logger.warning("Atomic replace failed for %s, writing directly", path)
    path.write_text(temp_path.read_text(encoding="utf-8"), encoding="utf-8")
    temp_path.unlink(missing_ok=True)

    if last_error:
        logger.warning("JSON replace error: %s", last_error)


def _empty_store():
    return {
        "next_id": 1,
        "runs": [],
    }


def init_store():
    runs_path = get_runs_path()
    snapshots_path = get_snapshots_path()

    if not runs_path.exists():
        _write_json(runs_path, _empty_store())
        logger.info("Created run store at %s", runs_path)

    if not snapshots_path.exists():
        _write_json(snapshots_path, {"snapshots": []})
        logger.info("Created portfolio snapshot store at %s", snapshots_path)


def _load_store():
    init_store()
    store = _read_json(get_runs_path(), _empty_store())

    if "runs" not in store:
        store["runs"] = []

    if "next_id" not in store:
        store["next_id"] = (max((run["id"] for run in store["runs"]), default=0) + 1)

    return store


def _save_store(store):
    _write_json(get_runs_path(), store)


def _find_run(store, run_id):
    for run in store["runs"]:
        if run["id"] == run_id:
            return run

    return None


def start_run(trigger_source="manual"):
    store = _load_store()
    run_id = store["next_id"]
    store["next_id"] = run_id + 1
    store["runs"].append(
        {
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
    )
    _save_store(store)
    logger.info("Started run %s from %s", run_id, trigger_source)
    return run_id


def save_run_success(run_id, watchlist, results):
    store = _load_store()
    run = _find_run(store, run_id)

    if run is None:
        raise ValueError(f"Run {run_id} was not found")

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
    _save_store(store)
    logger.info("Saved successful run %s with %s scores", run_id, len(results))
    return run


def save_run_failure(run_id, error, watchlist=None):
    store = _load_store()
    run = _find_run(store, run_id)

    if run is None:
        raise ValueError(f"Run {run_id} was not found")

    run["finished_at"] = _utc_now()
    run["status"] = "failed"
    run["error"] = str(error)

    if watchlist is not None:
        run["watchlist"] = list(watchlist)

    _save_store(store)
    logger.info("Saved failed run %s", run_id)
    return run


def save_portfolio_snapshot(snapshot, run_id=None):
    init_store()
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
    store = _load_store()
    run = _find_run(store, run_id)

    if run is None:
        return None

    return run


def get_latest_run():
    store = _load_store()

    if not store["runs"]:
        return None

    return store["runs"][-1]
