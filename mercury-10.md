# Mercury-10 Bitcoin miner

## Offline CPU and GPU benchmarks

I measured how much each processor contributed to the combined rate. Each figure below is in millions of hashes per second (MH/s).

| Run | CPU | GPU | Combined |
| --- | ---: | ---: | ---: |
| 26 | 0.408 | 49.613 | **50.021** |
| 29 | 5.921 | 30.890 | **36.811** |
| Change | +5.513 | −18.723 | **−13.210** |

The CPU gained 5.513 MH/s in run 29, but the GPU lost more than three times that amount. The combined rate fell by 26.4%. Tracking each processor separately revealed which component accounted for the drop.

**Next test.** I would hold the CPU thread count constant, vary GPU batch size and log temperatures and clock speeds during each 180-second run. These two observations alone cannot establish why GPU throughput changed.

These offline rates measure hash attempts. They do not establish accepted pool shares, earnings or energy efficiency.

## Digital logic verification

**Scope:** FPGA circuit simulation and reference comparisons, not physical benchmark certification.

A Python reference and simulated circuit matched all 256 documented inputs. Reset was applied at five points in simulation, and the system completed a new operation with the expected result.

**Engineering solution:** Gate board testing on known-input agreement, reset recovery and serial validation. Measure end-to-end timing on real hardware separately from simulated core cycle counts.

**Documented result:** 256/256 simulation comparisons matched; five reset recovery cases succeeded. No physical power or speed claim is made.

[Back to the engineering portfolio](README.md)
