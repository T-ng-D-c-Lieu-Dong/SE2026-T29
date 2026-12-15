"""Text searches with LIKE: what the person typed is matched literally, anywhere in a column."""

from __future__ import annotations

# The escape character the patterns below use; pass it as ``escape=`` to ``ilike``.
LIKE_ESCAPE = "\\"


def contains_pattern(text: str) -> str:
    """A LIKE pattern matching ``text`` anywhere, its % and _ taken literally."""
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"
