"""Check the arithmetic of two recorded offline runs. No hardware test is run."""

from dataclasses import dataclass
from decimal import Decimal


@dataclass(frozen=True)
class Run:
    number: int
    cpu: Decimal
    gpu: Decimal
    total: Decimal

    def __post_init__(self):
        if self.cpu + self.gpu != self.total:
            raise ValueError(f"Run {self.number} has an inconsistent total")


# Rates in MH/s, transcribed from the Mercury-10 portfolio table.
RUN_26 = Run(26, Decimal("0.408"), Decimal("49.613"), Decimal("50.021"))
RUN_29 = Run(29, Decimal("5.921"), Decimal("30.890"), Decimal("36.811"))


def report(first: Run, second: Run) -> str:
    change = second.total - first.total
    return "\n".join([
        "Mercury-10 recorded rates (MH/s)",
        "Run       CPU       GPU  Combined",
        *(f"{r.number:3} {r.cpu:9.3f} {r.gpu:9.3f} {r.total:9.3f}" for r in (first, second)),
        f"Net {second.cpu-first.cpu:+9.3f} {second.gpu-first.gpu:+9.3f} {change:+9.3f}",
        f"GPU share of run {first.number}: {first.gpu / first.total:.1%}",
        f"Combined change from run {first.number} to {second.number}: {change / first.total:+.2%}",
    ])


if __name__ == "__main__":
    print(report(RUN_26, RUN_29))
