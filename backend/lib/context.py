"""Per-request correlation id, readable from any handler/helper (audit log, error bodies)."""

import uuid
from contextvars import ContextVar
from datetime import datetime, timezone

request_id_var: ContextVar[str] = ContextVar("request_id", default="")


def new_request_id() -> str:
    return "req_" + uuid.uuid4().hex[:10]


def current_request_id() -> str:
    return request_id_var.get()


def now_iso() -> str:
    """Aware UTC timestamp as ISO string (stored as string: no naive-datetime traps)."""
    return datetime.now(timezone.utc).isoformat()
