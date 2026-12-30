import unittest
from dataclasses import replace
from decimal import Decimal

from mercury10 import RUN_26, RUN_29, report


class Mercury10Tests(unittest.TestCase):
    def test_recorded_rates(self):
        for run, expected in [(RUN_26, "50.021"), (RUN_29, "36.811")]:
            self.assertEqual(run.cpu + run.gpu, Decimal(expected))

    def test_reject_inconsistent_total(self):
        with self.assertRaises(ValueError):
            replace(RUN_29, total=Decimal("36.812"))

    def test_breakdown(self):
        lines = report(RUN_26, RUN_29).splitlines()
        self.assertEqual(lines[-3].split(), ["Net", "+5.513", "-18.723", "-13.210"])
        self.assertIn("99.2%", lines[-2])
        self.assertIn("-26.41%", lines[-1])
