"""Shared Mongo handle — import `client`/`db` from here (server.py, routers, seed.py)."""

import logging
import os
from pathlib import Path

from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel

load_dotenv(Path(__file__).parent.parent / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

logger = logging.getLogger(__name__)

# One entry per collection: every field a route filters, sorts, or dedupes on. Applied by ensure_indexes() at startup.
INDEXES: dict[str, list[IndexModel]] = {
    "users": [IndexModel([("user_id", ASCENDING)], name="user_id", unique=True)],
    "gir_accounts": [IndexModel([("user_id", ASCENDING)], name="user_id", unique=True)],
    "profiles": [
        IndexModel([("user_id", ASCENDING)], name="user_id", unique=True),
        IndexModel([("share.code", ASCENDING)], name="share_code", unique=True,
                   partialFilterExpression={"share.code": {"$type": "string"}}),
    ],
    "shared_schedules": [IndexModel([("code", ASCENDING)], name="code", unique=True)],
    "saved_friends": [IndexModel([("user_id", ASCENDING), ("code", ASCENDING)], name="user_code", unique=True)],
    "chat_messages": [IndexModel([("channel", ASCENDING), ("created_at", DESCENDING)], name="channel_created")],
    "request_batches": [IndexModel([("user_id", ASCENDING), ("client_key", ASCENDING)], name="idempotency", unique=True)],
    "audit_events": [IndexModel([("at", DESCENDING)], name="at_desc")],
    "fb_import": [
        IndexModel([("fb_uid", ASCENDING)], name="fb_uid", unique=True),
        IndexModel([("emails", ASCENDING)], name="emails"), IndexModel([("gir_usernames", ASCENDING)], name="gir_usernames"),
        IndexModel([("employee_ids", ASCENDING)], name="employee_ids"), IndexModel([("names", ASCENDING)], name="names"),
        IndexModel([("saved_friends.code", ASCENDING)], name="saved_codes"),
    ],
    "schedule_snapshots": [IndexModel([("user_id", ASCENDING)], name="user_id", unique=True)],
    "schedule_diffs": [IndexModel([("user_id", ASCENDING)], name="user_id", unique=True)],
    "shift_notes": [IndexModel([("user_id", ASCENDING), ("date", ASCENDING)], name="user_date", unique=True)],
    "push_subscriptions": [IndexModel([("endpoint", ASCENDING)], name="endpoint", unique=True),
                           IndexModel([("user_id", ASCENDING)], name="user_id")],
    "push_sent": [IndexModel([("key", ASCENDING)], name="key", unique=True),
                  IndexModel([("created_at", ASCENDING)], name="ttl", expireAfterSeconds=30 * 86400)],
    "cron_runs": [IndexModel([("run_id", ASCENDING)], name="run_id", unique=True),
                  IndexModel([("created_at", ASCENDING)], name="ttl", expireAfterSeconds=7 * 86400)],
    "colleague_names": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("name", ASCENDING)], name="name")],
    "colleague_jobs": [IndexModel([("user_id", ASCENDING), ("date", ASCENDING), ("colleague_id", ASCENDING)], name="user_date_colleague", unique=True)],
    "live_overrides": [IndexModel([("user_id", ASCENDING), ("date", ASCENDING)], name="user_date", unique=True)],
    "manual_shifts": [IndexModel([("user_id", ASCENDING), ("date", ASCENDING)], name="user_date", unique=True)],
    "demo_requests": [IndexModel([("user_id", ASCENDING), ("BusinessDate", ASCENDING)], name="user_date")],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)
