import json
import logging
import unittest
from dataclasses import replace
from datetime import datetime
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
        for value in (
            "2026-12-28T20:44:00+00:00",  # 12:44 PST on Monday
            "2026-12-27T21:00:00+00:00",  # Sunday
            "2026-04-03T20:00:00+00:00",  # Good Friday (NYSE closed)
        ):
            with self.subTest(value=value), patch("src.main.run_analysis") as analysis:
                self.assertIsNone(scheduler.run_scheduled(now=instant(value)))
                analysis.assert_not_called()
        self.assertFalse((self.settings.data_dir / "runs.json").exists())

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
            score.assert_called_once_with(["AAPL"], include_news=False)

        self.assertEqual(first["status"], "success")
        self.assertEqual(first["trigger_source"], "schedule")
        self.assertEqual(first["scheduled_date"], "2026-12-28")
        self.assertIsNone(second)
        runs = json.loads(storage.get_runs_path().read_text(encoding="utf-8"))["runs"]
        self.assertEqual(len(runs), 1)
        log_file = self.settings.data_dir / "logs" / "2026-12-28.log"
        self.assertIn("Analysis complete", log_file.read_text(encoding="utf-8"))

    def test_failure_is_saved_and_not_retried_on_same_date(self):
        with patch("src.main.get_watchlist", side_effect=ValueError("test failure")) as watchlist:
            result = scheduler.run_scheduled(now=instant("2026-12-28T21:00:00+00:00"))
            self.assertIsNone(scheduler.run_scheduled(now=instant("2026-12-28T21:01:00+00:00")))
            watchlist.assert_called_once()

        self.assertEqual(result["status"], "failed")
        self.assertEqual(storage.get_latest_run()["error"], "test failure")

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
