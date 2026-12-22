"""Shared numeric validation helpers for the turning adapter."""

import math


def dimension(value, label, minimum, unit="mm"):
    if type(value) not in (int, float) or not math.isfinite(value) or value < minimum:
        raise ValueError(f"{label} must be at least {minimum:g} {unit}.")
    return value
