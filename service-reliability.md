# Service reliability — Book Studio and GlobalParcelTrack

**Scope:** Local test suites and simulated database/mail services.

Book Studio synchronization cases covered lost responses, offline edits and revision conflicts. GlobalParcelTrack examined a notification failure after a database commit, where replay could repeat a write.

**Engineering solution:** Reject stale revisions, reconcile lost acknowledgments before retrying, and separate notification retries from the original transaction using a durable pending record and stable identifier.

**Documented result:** Eleven synchronization tests passed in the described Book Studio suite, including prevention of an older local copy overwriting a newer draft. The notification queue remains a proposed design for the replay case.
