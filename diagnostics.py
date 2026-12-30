"""Independent educational implementations of selected portfolio concepts."""

def classify_results(payload):
    if not isinstance(payload, dict) or not isinstance(payload.get("results"), list):
        return "inconclusive"
    return "matches" if payload["results"] else "no_matches"

def fresh_reading(age_ms, limit_ms=5000):
    return 0 <= age_ms <= limit_ms

def save_revision(current, expected, body):
    if current["revision"] != expected:
        return {"status": "conflict", "record": dict(current)}
    return {"status": "saved", "record": {"revision": expected + 1, "body": body}}

def sensor_status(entry_seconds, exit_seconds, now_seconds, timeout_seconds=3):
    if exit_seconds is not None:
        elapsed = exit_seconds - entry_seconds
        if elapsed < 0:
            return "invalid_sequence"
        return "within_window" if elapsed <= timeout_seconds else "late_exit"
    return "investigate" if now_seconds - entry_seconds >= timeout_seconds else "waiting"

if __name__ == "__main__":
    print("Missing results:", classify_results({}))
    print("Explicit empty results:", classify_results({"results": []}))
    print("Stale telemetry:", fresh_reading(5001))
    print("Conflicting revision:", save_revision({"revision": 2, "body": "new"}, 1, "old")["status"])
    print("Missing exit signal:", sensor_status(12, None, 15))
