# Mercury-10 — Digital logic verification

**Scope:** FPGA circuit simulation and reference comparisons, not physical benchmark certification.

A Python reference and simulated circuit matched all 256 documented inputs. Reset was applied at five points in simulation, and the system completed a new operation with the expected result.

**Engineering solution:** Gate board testing on known-input agreement, reset recovery and serial validation. Measure end-to-end timing on real hardware separately from simulated core cycle counts.

**Documented result:** 256/256 simulation comparisons matched; five reset recovery cases succeeded. No physical power or speed claim is made.
