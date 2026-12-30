# Brittney J. Cofield | Engineering Portfolio

**Technical support · Systems engineering · Automation · Software reliability**

Independent engineering projects focused on diagnosing faults, validating changes, and making technical decisions understandable to users and support teams.

## Selected engineering projects

| Project | Engineering focus | Documented result |
|---|---|---|
| [Mercury OS](mercury-os.md) | Virtual boot, release validation | Two virtual boot previews; both test disks retained identical fingerprints |
| [MercSearch](mercsearch.md) | API troubleshooting and response validation | Seven documented simulated API scenarios; missing result fields identified as ambiguous |
| [Mercalla OS and Halo](mercalla.md) | Incident workflows, field-support UI | Three simulated support cases with exportable notes; lens-view concept |
| [Service reliability](service-reliability.md) | Recovery, synchronization, data integrity | Eleven documented synchronization tests; stale draft overwrite protection |
| [BrittNet and Windows diagnostics](infrastructure.md) | Connectivity, local service troubleshooting | Documented dashboard recovery and port-conflict resolution |
| [Miami After Dark](#miami-after-dark) | WebGL game development and testing | Completed seven race events and checked restart, timeout and elimination behavior |
| [Mercury-10 Bitcoin miner](#mercury-10-bitcoin-miner) | CPU and GPU performance testing | 50.021 MH/s combined in an offline benchmark |
| [Mercury-10](mercury-10.md) | Digital logic and hardware verification | 256 reference comparisons and five reset scenarios in simulation |
| [Robotics and quantum studies](emerging-tech.md) | Sensor diagnostics and computational models | Simulated sensor-timing case and two-qubit software study |

## Miami After Dark

I built an offline WebGL racing game with mission checkpoints. To test how the game handles interrupted races, I checked three situations alongside normal race completion.

| Scenario | Question the test addressed |
|---|---|
| Restart | Does the next attempt begin in the expected state? |
| Timeout | What happens when the timer expires before the finish? |
| Elimination | Does elimination end the active attempt correctly? |

**Result** — My local game logic test completed all seven race events and covered all three scenarios. The test focused on race progression and state changes. Graphics performance was outside its scope.

## Mercury-10 Bitcoin miner

I tracked CPU and GPU throughput separately to see which processor contributed most to the combined hash rate. The table compares two recorded offline runs in millions of hashes per second (MH/s).

| Benchmark run | CPU (MH/s) | GPU (MH/s) | Combined (MH/s) |
|---|---:|---:|---:|
| 26 | 0.408 | 49.613 | **50.021** |
| 29 | 5.921 | 30.890 | **36.811** |

**Engineering finding** — The GPU accounted for 99.2% of the throughput in run 26. Run 29 recorded a higher CPU rate, yet the combined rate fell by 13.210 MH/s. Reporting both components made it clear why CPU speed alone was a poor measure of overall performance.

**Validation** — All three timed trials in run 29 passed the benchmark checks. These results measure local processing performance. Live pool acceptance and BTC payouts remain unverified.

## Reproduce the technical examples

This repository includes small, newly prepared educational examples inspired by the documented engineering cases. They are **not the original product source code**, production deployments, or evidence of earlier tests. They demonstrate response validation, stale telemetry detection, revision protection and sensor timing.

```bash
python -m unittest -v
python diagnostics.py
```

Python 3.10+; no third-party dependencies or network access required.

## Technical foundation

- Windows, Linux, Python, TypeScript, Node.js, PostgreSQL
- HTTP/API diagnostics, service configuration, virtual machines and regression testing
- Cloudflare D1/R2 project work, access controls and revision checks
- Client support, incident documentation and clear handoffs
- TestOut IT Fundamentals Pro (2023)

## Engineering approach

1. Establish the expected behavior and gather evidence.
2. Reproduce the issue with controlled inputs.
3. Separate the symptom from its possible causes.
4. Validate the proposed correction and document remaining risk.
5. Communicate the next action in plain language.

## Scope and evidence

Project descriptions summarize the existing engineering portfolio and distinguish documented tests, simulations, prototypes and proposed hardware. Historical findings are reported as documented, not independently re-run in this repository. No proprietary source, credentials, live customer data, or personal contact details are included.
