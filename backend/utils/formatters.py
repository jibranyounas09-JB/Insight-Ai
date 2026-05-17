import os

def format_currency(value: float | int) -> str:
    try:
        val = float(value)
        if val >= 1_000_000:
            return f"${val / 1_000_000:g}M"
        if val >= 1_000:
            return f"${val / 1_000:g}K"
        return f"${val:g}"
    except (ValueError, TypeError):
        return "$0"
