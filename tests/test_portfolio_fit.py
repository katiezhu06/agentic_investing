import unittest
from copy import deepcopy
from decimal import Decimal
from pathlib import Path

from src.analysis.portfolio_fit import simulate_purchase
from src.data.portfolio_data import load_holdings


SAMPLE_CSV = Path(__file__).resolve().parents[1] / "examples" / "sample_portfolio.csv"


class PortfolioPurchaseTests(unittest.TestCase):
    def setUp(self):
        self.holdings = load_holdings(SAMPLE_CSV)

    def test_sample_purchase_preserves_total_and_updates_weights(self):
        result = simulate_purchase(self.holdings, "nvda", "1000")

        self.assertEqual(result["ticker"], "NVDA")
        self.assertEqual(result["sector"], "Information Technology")
        self.assertEqual(result["holdings_after"]["NVDA"]["market_value"], Decimal("2500"))
        self.assertEqual(result["holdings_after"]["CASH"]["market_value"], Decimal("0"))

        before, after = result["before"], result["after"]
        total = Decimal("10000")
        self.assertEqual(before["total_value"], total)
        self.assertEqual(after["total_value"], total)
        for key, old_value, new_value in (
            ("stock_weight", 1500, 2500),
            ("sector_weight", 7000, 8000),
            ("cash_weight", 1000, 0),
        ):
            self.assertAlmostEqual(before[key], old_value / total)
            self.assertAlmostEqual(after[key], new_value / total)

    def test_rejects_purchase_that_exceeds_cash(self):
        with self.assertRaisesRegex(ValueError, "Insufficient cash"):
            simulate_purchase(self.holdings, "NVDA", "1000.01")

    def test_original_holdings_and_csv_are_unchanged(self):
        original = deepcopy(self.holdings)
        csv_before = SAMPLE_CSV.read_bytes()

        result = simulate_purchase(self.holdings, "NVDA", "500")

        self.assertEqual(self.holdings, original)
        self.assertEqual(SAMPLE_CSV.read_bytes(), csv_before)
        for symbol in self.holdings:
            self.assertIsNot(result["holdings_after"][symbol], self.holdings[symbol])

    def test_cash_is_not_counted_in_sector_even_when_sector_labels_match(self):
        self.holdings["CASH"]["sector"] = "Information Technology"

        result = simulate_purchase(self.holdings, "NVDA", "500")

        self.assertEqual(result["before"]["sector_weight"], Decimal("0.70"))
        self.assertEqual(result["after"]["sector_weight"], Decimal("0.75"))

    def test_rejects_unknown_ticker_and_non_positive_amount(self):
        with self.assertRaisesRegex(ValueError, "not a stock ticker"):
            simulate_purchase(self.holdings, "TSLA", "500")
        for amount in ("0", "-1"):
            with self.subTest(amount=amount):
                with self.assertRaisesRegex(ValueError, "must be a positive number"):
                    simulate_purchase(self.holdings, "NVDA", amount)
