"""Ownership policy for identities asserted by a trusted upstream.

This does not authenticate headers. Reserved legacy identities are quarantined,
even when a client knows their exact value; an administrator must verify and
reassign ownership before those records can be accessed through booking APIs.
"""

from uuid import UUID

# A signed-in patient's bookings belong to "user:<account id>". A caller asserting X-User-Id may
# not use the prefix, so a header can never act as an account.
ACCOUNT_OWNER_PREFIX = "user:"


def is_quarantined_owner(owner: str) -> bool:
    return owner.startswith("legacy_") or owner in {"anonymous", "unassigned"}


def account_owner_id(user_id: UUID) -> str:
    return f"{ACCOUNT_OWNER_PREFIX}{user_id}"


def is_account_owner(owner: str) -> bool:
    return owner.startswith(ACCOUNT_OWNER_PREFIX)
