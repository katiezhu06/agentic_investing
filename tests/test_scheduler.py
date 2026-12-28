import json
import logging
import unittest
from dataclasses import replace
from datetime import datetime
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from config import load_settings
from src import scheduler, storage
from src.main import run_analysis


def instant(value):
    return datetime.fromisoformat(value)


class SchedulerTests(unittest.TestCase):
    def setUp(self):
        data_dir = Path(self.enterContext(TemporaryDirectory())) / "data"
        self.settings = replace(
            load_settings(), data_dir=data_dir, log_level="INFO",
            timezone="America/Los_Angeles", run_time="12:45",
            skip_weekends=True, skip_market_holidays=True,
        )
        self.enterContext(patch("config._SETTINGS", self.settings))
        root = logging.getLogger()
        self.enterContext(patch.object(root, "handlers", []))
        self.addCleanup(root.setLevel, root.level)
        self.addCleanup(lambda: [handler.close() for handler in root.handlers])

    def test_calendar_skips_early_weekend_and_exchange_holiday(self):
        for value, reason in (
            ("2026-12-28T20:44:00+00:00", "before RUN_TIME"),
            ("2026-12-27T21:00:00+00:00", "weekend"),
            ("2026-04-03T20:00:00+00:00", "NYSE closed"),
        ):
            with (
                self.subTest(value=value),
                patch("src.main.run_analysis") as analysis,
                self.assertLogs(scheduler.__name__, level="DEBUG") as logs,
            ):
                self.assertIsNone(scheduler.run_scheduled(now=instant(value)))
                analysis.assert_not_called()
                self.assertTrue(logs.output[0].endswith(f": {reason}"))
        self.assertFalse((self.settings.data_dir / "runs.json").exists())

    def test_cli_logs_skip_reason_only_at_debug_level(self):
        fixed_time = instant("2026-12-27T21:00:00+00:00")
        for level in ("DEBUG", "INFO"):
            with (
                self.subTest(level=level),
                patch("config._SETTINGS", replace(self.settings, log_level=level)),
                patch.object(scheduler, "datetime") as clock,
                patch("sys.stderr", new_callable=StringIO) as stderr,
            ):
                clock.now.return_value = fixed_time
                self.assertEqual(scheduler.main([]), 0)
                self.assertEqual("weekend" in stderr.getvalue(), level == "DEBUG")
                # Model the next CLI invocation with a fresh root logger.
                for handler in logging.getLogger().handlers[:]:
                    logging.getLogger().removeHandler(handler)
                    handler.close()
        self.assertFalse((self.settings.data_dir / "runs.json").exists())
        self.assertFalse((self.settings.data_dir / "logs").exists())

    def test_dst_and_check_only(self):
        with patch("src.main.run_analysis") as analysis, patch("builtins.print") as output:
            scheduler.run_scheduled(now=instant("2026-07-06T19:44:00+00:00"), check_only=True)
            self.assertIn("before RUN_TIME", output.call_args.args[0])
            scheduler.run_scheduled(now=instant("2026-07-06T19:45:00+00:00"), check_only=True)
            self.assertIn("due by time and market calendar", output.call_args.args[0])
        analysis.assert_not_called()
        self.assertFalse(self.settings.data_dir.exists())

    def test_calendar_flags_can_allow_weekends_and_holidays(self):
        for overrides, value in (
            ({"skip_weekends": False}, "2026-12-27T21:00:00+00:00"),
            ({"skip_market_holidays": False}, "2026-04-03T20:00:00+00:00"),
        ):
            with (
                self.subTest(overrides=overrides),
                patch("config._SETTINGS", replace(self.settings, **overrides)),
                patch("builtins.print") as output,
            ):
                scheduler.run_scheduled(now=instant(value), check_only=True)
                self.assertIn("due by time and market calendar", output.call_args.args[0])

    def test_all_skipped_run_keeps_reasons_after_scheduler_failure(self):
        with (
            patch("src.main.get_watchlist", return_value=["SLOW"]),
            patch("src.main.load_shared_market_score", return_value=(None, [])),
            patch("src.data.market_data.yf.Ticker", side_effect=TimeoutError("private url")),
        ):
            result = scheduler.run_scheduled(now=instant("2026-12-28T23:00:00+00:00"))
        self.assertEqual(result["status"], "failed")
        self.assertEqual(storage.get_latest_run()["skipped"], {"SLOW": "Stock info request timed out"})

    def test_catches_up_once_after_wake_and_stores_daily_log(self):
        result = {
            "symbol": "AAPL", "total_score": 40, "max_score": 60,
            "fundamental": {}, "technical": {}, "market": {},
        }
        with (
            patch("src.main.get_watchlist", return_value=["AAPL"]),
            patch("src.main.run_watchlist", return_value=[result]) as score,
        ):
            first = scheduler.run_scheduled(now=instant("2026-12-28T23:00:00+00:00"))
            second = scheduler.run_scheduled(now=instant("2026-12-29T04:00:00+00:00"))
            score.assert_called_once_with(["AAPL"], include_news=False, skipped={})

        self.assertEqual(first["status"], "success")
        self.assertEqual(first["trigger_source"], "schedule")
        self.assertEqual(first["scheduled_date"], "2026-12-28")
        self.assertIsNone(second)
        runs = json.loads(storage.get_runs_path().read_text(encoding="utf-8"))["runs"]
        self.assertEqual(len(runs), 1)
        log_file = self.settings.data_dir / "logs" / "2026-12-28.log"
        self.assertIn("Analysis complete", log_file.read_text(encoding="utf-8"))

    def test_crashed_schedule_is_closed_and_retried_only_after_lock_is_free(self):
        now = instant("2026-12-28T21:00:00+00:00")
        day = now.date()
        result = {
            "symbol": "AAPL", "total_score": 40, "max_score": 60,
            "fundamental": {}, "technical": {}, "market": {},
        }
        with storage.analysis_lock():
            original = storage.start_run("schedule", scheduled_date=day)
            self.assertIsNone(scheduler.run_scheduled(now=now))
            self.assertEqual(storage.get_run(original)["status"], "running")

        with (
            patch("src.main.get_watchlist", return_value=["AAPL"]),
            patch("src.main.run_watchlist", return_value=[result]) as score,
        ):
            retried = scheduler.run_scheduled(now=now)
            self.assertIsNotNone(retried)
            self.assertEqual(retried["status"], "success")
            self.assertNotEqual(retried["id"], original)
            self.assertEqual(retried["scheduled_date"], day.isoformat())
            self.assertIsNone(scheduler.run_scheduled(now=now))
            score.assert_called_once()
        previous = storage.get_run(original)
        self.assertEqual(previous["status"], "failed")
        self.assertTrue(previous["finished_at"])
        self.assertIn("interrupt", previous["error"].lower())

    def test_third_interrupted_attempt_is_closed_without_a_fourth_run(self):
        now = instant("2026-12-28T21:00:00+00:00")
        day = now.date()

        for _ in range(storage.SCHEDULED_MAX_ATTEMPTS - 1):
            run_id = storage.start_run("schedule", scheduled_date=day)
            storage.save_run_failure(run_id, "test failure")

        original = storage.start_run("schedule", scheduled_date=day)
        with patch("src.main.get_watchlist") as watchlist:
            self.assertIsNone(scheduler.run_scheduled(now=now))
            watchlist.assert_not_called()

        previous = storage.get_run(original)
        self.assertEqual(previous["status"], "failed")
        self.assertIn("interrupt", previous["error"].lower())
        runs = json.loads(storage.get_runs_path().read_text(encoding="utf-8"))["runs"]
        self.assertEqual(len(runs), storage.SCHEDULED_MAX_ATTEMPTS)
        self.assertTrue(storage.scheduled_date_is_done(day))

    def test_failure_is_retried_up_to_three_attempts_on_same_date(self):
        with patch("src.main.get_watchlist", side_effect=ValueError("test failure")) as watchlist:
            first = scheduler.run_scheduled(now=instant("2026-12-28T21:00:00+00:00"))
            second = scheduler.run_scheduled(now=instant("2026-12-28T21:01:00+00:00"))
            third = scheduler.run_scheduled(now=instant("2026-12-28T21:02:00+00:00"))
            fourth = scheduler.run_scheduled(now=instant("2026-12-28T21:03:00+00:00"))
            self.assertEqual(watchlist.call_count, 3)

        self.assertEqual(first["status"], "failed")
        self.assertEqual(second["status"], "failed")
        self.assertEqual(third["status"], "failed")
        self.assertIsNone(fourth)
        runs = json.loads(storage.get_runs_path().read_text(encoding="utf-8"))["runs"]
        self.assertEqual(len(runs), 3)
        self.assertEqual([run["scheduled_date"] for run in runs], ["2026-12-28"] * 3)
        self.assertEqual(storage.get_latest_run()["error"], "test failure")

    def test_success_after_a_failed_attempt_ends_retries_for_that_date(self):
        result = {
            "symbol": "AAPL", "total_score": 40, "max_score": 60,
            "fundamental": {}, "technical": {}, "market": {},
        }
        with (
            patch("src.main.get_watchlist", side_effect=[ValueError("test failure"), ["AAPL"]]) as watchlist,
            patch("src.main.run_watchlist", return_value=[result]) as score,
        ):
            failed = scheduler.run_scheduled(now=instant("2026-12-28T21:00:00+00:00"))
            succeeded = scheduler.run_scheduled(now=instant("2026-12-28T21:01:00+00:00"))
            later = scheduler.run_scheduled(now=instant("2026-12-28T21:02:00+00:00"))
            self.assertEqual(watchlist.call_count, 2)
            score.assert_called_once_with(["AAPL"], include_news=False, skipped={})

        self.assertEqual(failed["status"], "failed")
        self.assertEqual(succeeded["status"], "success")
        self.assertIsNone(later)
        runs = json.loads(storage.get_runs_path().read_text(encoding="utf-8"))["runs"]
        self.assertEqual(len(runs), 2)

    def test_manual_and_scheduled_runs_share_the_overlap_lock(self):
        with storage.analysis_lock(), patch("src.main.get_watchlist") as watchlist:
            with self.assertLogs("src.main", level="WARNING") as logs:
                self.assertIsNone(run_analysis())
                self.assertIsNone(
                    scheduler.run_scheduled(now=instant("2026-12-28T21:00:00+00:00"))
                )
            watchlist.assert_not_called()
        self.assertIn("Skipping manual run", logs.output[0])
        self.assertIn("Skipping schedule run", logs.output[1])
        self.assertFalse((self.settings.data_dir / "runs.json").exists())
