"""Append-only audit log for critical writes."""

import uuid
from typing import Any

from lib.context import current_request_id, now_iso
from lib.db import db

AUDIT_FIELDS_SKIP = {"_id"}


def _clean(doc: dict | None) -> dict | None:
    if doc is None:
        return None
    return {k: v for k, v in doc.items() if k not in AUDIT_FIELDS_SKIP}


async def write_audit(
    actor: dict,
    action: str,
    entity_type: str,
    entity_id: str,
    summary: str,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
) -> None:
    await db.audit_events.insert_one({
        "id": str(uuid.uuid4()),
        "at": now_iso(),
        "actor_id": actor["user_id"],
        "actor_name": actor.get("name", ""),
        "action": action,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "summary": summary,
        "before": _clean(before),
        "after": _clean(after),
        "request_id": current_request_id(),
    })
