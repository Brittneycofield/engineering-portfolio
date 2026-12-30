import unittest
from diagnostics import classify_results, fresh_reading, save_revision, sensor_status

class DiagnosticsTests(unittest.TestCase):
    def test_missing_results(self):
        self.assertEqual(classify_results({}), "inconclusive")
    def test_invalid_results(self):
        self.assertEqual(classify_results({"results": None}), "inconclusive")
    def test_explicit_empty(self):
        self.assertEqual(classify_results({"results": []}), "no_matches")
    def test_match(self):
        self.assertEqual(classify_results({"results": ["record"]}), "matches")
    def test_freshness_boundaries(self):
        for age, expected in [(-1, False), (0, True), (3000, True), (5000, True), (5001, False)]:
            with self.subTest(age=age):
                self.assertEqual(fresh_reading(age), expected)
    def test_revision_conflict(self):
        current = {"revision": 2, "body": "new"}
        self.assertEqual(save_revision(current, 1, "old"), {"status": "conflict", "record": current})
    def test_revision_success(self):
        self.assertEqual(save_revision({"revision": 2, "body": "new"}, 2, "next"), {"status": "saved", "record": {"revision": 3, "body": "next"}})
    def test_sensor_waiting(self):
        self.assertEqual(sensor_status(12, None, 14), "waiting")
    def test_sensor_timeout(self):
        self.assertEqual(sensor_status(12, None, 15), "investigate")
    def test_sensor_within_window(self):
        self.assertEqual(sensor_status(12, 14.1, 15), "within_window")
    def test_sensor_late(self):
        self.assertEqual(sensor_status(12, 15.1, 16), "late_exit")
    def test_sensor_invalid(self):
        self.assertEqual(sensor_status(12, 11, 15), "invalid_sequence")

if __name__ == "__main__":
    unittest.main()
