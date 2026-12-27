import json
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier
from types import SimpleNamespace
from unittest.mock import patch

from datetime import date

from src import storage


class StorageTests(unittest.TestCase):
    def setUp(self):
        self.data_dir = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(
            storage, "get_settings", return_value=SimpleNamespace(data_dir=self.data_dir)
        ))

    def test_skip_reasons_survive_success_and_all_skipped_failure(self):
        skipped = {"SHORT": "Only 5 usable bars"}
        result = {"symbol": "OK", "total_score": 48, "max_score": 60,
                  "fundamental": {}, "technical": {}, "market": {}}
        storage.save_run_success(storage.start_run(), ["SHORT", "OK"], [result], skipped=skipped)
        storage.save_run_failure(storage.start_run(), "None scored", ["SHORT"], skipped=skipped)
        first, second = storage.list_runs()
        self.assertEqual(first["skipped"], skipped)
        self.assertEqual(second["skipped"], skipped)
        self.assertEqual(second["scores"], [])

    def test_overlapping_runs_preserve_unique_ids_and_final_records(self):
        workers = 8
        start = Barrier(workers, timeout=5)

        def finish_run(index):
            start.wait()
            ticker = f"TEST{index}"
            run_id = storage.start_run(f"source-{index}")
            storage.save_run_failure(run_id, "test failure", watchlist=[ticker])
            storage.save_portfolio_snapshot({"ticker": ticker}, run_id=run_id)
            return run_id, ticker

        with ThreadPoolExecutor(max_workers=workers) as pool:
            runs = list(pool.map(finish_run, range(workers)))

        self.assertEqual(sorted(run_id for run_id, _ in runs), list(range(1, workers + 1)))
        for run_id, ticker in runs:
            run = storage.get_run(run_id)
            self.assertEqual(run["status"], "failed")
            self.assertEqual(run["watchlist"], [ticker])

        snapshots = json.loads(storage.get_snapshots_path().read_text(encoding="utf-8"))
        self.assertCountEqual(
            [(item["run_id"], item["snapshot"]["ticker"]) for item in snapshots["snapshots"]],
            runs,
        )

    def test_failed_replace_preserves_previous_history(self):
        run_id = storage.start_run()
        runs_path = storage.get_runs_path()
        before = runs_path.read_bytes()

        with patch.object(Path, "replace", side_effect=PermissionError("disk unavailable")), patch(
            "src.storage.time.sleep"
        ):
            with self.assertRaises(PermissionError):
                storage.save_run_failure(run_id, "test failure")

        self.assertEqual(runs_path.read_bytes(), before)
        self.assertEqual(list(self.data_dir.glob("*.tmp")), [])
        self.assertEqual(storage.get_run(run_id)["status"], "running")

    def test_nonfinite_score_cannot_corrupt_saved_history(self):
        run_id = storage.start_run()
        runs_path = storage.get_runs_path()
        before = runs_path.read_bytes()
        result = {
            "symbol": "TEST",
            "total_score": 30,
            "fundamental": {},
            "technical": {},
            "market": {"price_to_ma20_ratio": float("nan")},
        }
        with self.assertRaises(ValueError):
            storage.save_run_success(run_id, ["TEST"], [result])
        self.assertEqual(runs_path.read_bytes(), before)
        self.assertEqual(list(self.data_dir.glob("*.tmp")), [])

    def test_existing_nonfinite_history_does_not_block_new_runs(self):
        run_id = storage.start_run()
        runs_path = storage.get_runs_path()
        legacy = json.loads(runs_path.read_text(encoding="utf-8"))
        legacy["runs"][0]["market_snapshot"] = {"ratio": float("inf")}
        runs_path.write_text(json.dumps(legacy), encoding="utf-8")

        self.assertEqual(storage.start_run(), run_id + 1)
        self.assertIsNone(storage.get_run(run_id)["market_snapshot"]["ratio"])
        self.assertNotIn("Infinity", runs_path.read_text(encoding="utf-8"))

    def test_failed_scheduled_run_can_retry_until_attempt_limit(self):
        day = date(2026, 12, 28)

        for _ in range(storage.SCHEDULED_MAX_ATTEMPTS):
            run_id = storage.start_run("schedule", scheduled_date=day)
            self.assertIsNotNone(run_id)
            storage.save_run_failure(run_id, "test failure")

        self.assertIsNone(storage.start_run("schedule", scheduled_date=day))
        self.assertTrue(storage.scheduled_date_is_done(day))
        self.assertEqual(
            len(json.loads(storage.get_runs_path().read_text(encoding="utf-8"))["runs"]),
            storage.SCHEDULED_MAX_ATTEMPTS,
        )
