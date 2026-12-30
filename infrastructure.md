# BrittNet and Windows technical support

**Scope:** Network design, local service troubleshooting and documented verification.

The Windows dashboard showed stale data after updates stopped. The Python connector configuration was corrected and fresh readings resumed; a separate startup port conflict was resolved by changing configuration and retesting.

BrittNet documents how to separate device association, local portal access and upstream service reachability.

**Engineering solution:** Check the source timestamp, service connection and displayed reading independently. Compare multiple devices before changing individual settings during a suspected shared outage.

**Documented result:** Fresh readings resumed after the connector change, and the port conflict was resolved in the documented separate case.
