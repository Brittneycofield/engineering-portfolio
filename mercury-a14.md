# Mercury A14 | AI accelerator concept

![Mercury A14 processor concept rendering](mercury-a14.png)

I designed this study to answer a specific question. Can an accelerator sustain 35,000 output tokens per second at 20% compute utilization within a 550 W power budget, without relying on sparsity?

These figures are design targets. The rendering illustrates the concept. Physical performance remains unverified.

## Proposed validation

1. Fix the model, precision, batch size, input length and generated length. Use dense weights and disable sparse execution.
2. Define utilization against peak dense compute at the selected precision. Record useful operations per second and the peak used for comparison.
3. After warm-up, time the decode phase and log output tokens, board power, temperature and clock speed over the same interval.
4. Repeat each configuration three times. Report throughput, peak board power and output tokens per joule for each run. Keep modeled estimates separate from device measurements.

At exactly 550 W, the throughput goal implies about 63.6 output tokens per joule. A 10% power overrun would reach 605 W and miss the original budget, even if throughput held steady.

[Return to the portfolio]()
