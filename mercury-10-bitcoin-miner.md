# Mercury-10 Bitcoin miner

**Why did total throughput fall when the CPU got faster?**

I built an offline benchmark to measure how much work the CPU and GPU each contribute. In run 26 the GPU accounted for 99.2% of the total. That made the GPU rate the first number I checked when the combined rate fell in run 29.

## Two recorded runs

Rates are in millions of hashes per second (MH/s). The change row subtracts run 26 from run 29.

| Offline run | CPU | GPU | Combined |
|:--|--:|--:|--:|
| 26 | 0.408 | 49.613 | **50.021** |
| 29 | 5.921 | 30.890 | **36.811** |
| Change | +5.513 | −18.723 | **−13.210** |

The CPU gain offset about 29% of the GPU loss. Combined throughput fell **26.41%**. All three timed trials in run 29 passed the benchmark checks. Those checks establish that the run completed as expected. They do not explain why the GPU slowed down.

To isolate the effect of GPU batch size, I would hold the device, CPU thread count and test duration fixed. I would repeat each setting and compare the median combined rate alongside each processor’s contribution.

## How I checked the implementation

In version 3.1, I used Python to coordinate short tuning trials and designed a separate 180-second workload to check sustained performance. The JSON report records settings, elapsed time, processor counts and failures.

- **CPU correctness.** I compared the first and last hashes from native C test batches against Python’s `hashlib`. A separate Python fallback test covered 4,096 block headers.
- **Test scope.** The v3.1 development checks include a short Linux CPU test. The two rates above came from earlier runs. Physical GPU validation and the full 180-second test remain open for v3.1.
- **Circuit simulation.** The [FPGA verification study](mercury-10.md) compares simulated outputs with a reference and tests recovery after reset. It measures a separate part of the project.

## Check the arithmetic locally

From the repository root, run these commands with Python 3.10 or later.

```sh
python mercury10.py
python -m unittest test_mercury10 -v
```

The [analysis script](mercury10.py) uses the two recorded rows above. The [tests](test_mercury10.py) check the totals, reject a mismatched value and verify the component changes. The script runs offline without mining software or a wallet. It recomputes the comparison only. These figures establish no pool acceptance or earnings.

[Return to the engineering portfolio](README.md)
