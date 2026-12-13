"""Web Push (VAPID): notifications that reach the phone even when 4Staff is fully closed.
The VAPID key pair is generated once and kept in Mongo (meta._id="vapid") so every environment signs consistently."""

import asyncio
import base64
import json
import logging
import os
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi import HTTPException
from py_vapid import Vapid02
from pymongo.errors import DuplicateKeyError
from pywebpush import WebPushException, webpush

from lib import gir
from lib.db import db
from lib.schedule_diff import detect
from models.staff import Settings

logger = logging.getLogger(__name__)
REFRESH_AFTER = timedelta(hours=6)  # closed app: re-read the GIR schedule at most this often
_vapid: tuple[Vapid02, str] | None = None


async def vapid() -> tuple[Vapid02, str]:
    """(signing key, public applicationServerKey as base64url)."""
    global _vapid
    if _vapid:
        return _vapid
    doc = await db.meta.find_one({"_id": "vapid"})
    if not doc:
        v = Vapid02()
        v.generate_keys()
        try:
            await db.meta.insert_one({"_id": "vapid", "private_pem": v.private_pem().decode()})
        except DuplicateKeyError:
            pass
        doc = await db.meta.find_one({"_id": "vapid"})
    key = Vapid02.from_pem(doc["private_pem"].encode())
    raw = key.public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    _vapid = (key, base64.urlsafe_b64encode(raw).decode().rstrip("="))
    return _vapid


async def user_settings(uid: str) -> Settings:
    doc = await db.profiles.find_one({"user_id": uid}, {"settings": 1}) or {}
    try:
        return Settings(**(doc.get("settings") or {}))
    except Exception:
        return Settings()


def _send(sub: dict, data: str, key: Vapid02) -> None:
    claims = {"sub": f"mailto:{os.environ.get('ADMIN_EMAIL') or 'powiadomienia@4staff.app'}"}
    webpush({"endpoint": sub["endpoint"], "keys": sub["keys"]}, data, key, claims, ttl=6 * 3600, timeout=10)


async def send_to_user(uid: str, title: str, body: str, tag: str, url: str = "/") -> int:
    subs = await db.push_subscriptions.find({"user_id": uid}, {"_id": 0}).to_list(20)
    if not subs:
        return 0
    key, _ = await vapid()
    data = json.dumps({"title": title, "body": body[:240], "tag": tag, "url": url})
    sent = 0
    for s in subs:
        try:
            await asyncio.to_thread(_send, s, data, key)
            sent += 1
        except WebPushException as e:
            code = e.response.status_code if e.response is not None else None
            if code in (404, 410):  # the browser dropped this subscription
                await db.push_subscriptions.delete_one({"endpoint": s["endpoint"]})
            else:
                logger.warning("web push failed (%s) for %s", code, uid)
        except Exception as e:  # unreachable push service etc.
            logger.warning("web push error for %s: %s", uid, str(e)[:200])
    return sent


async def _once(key: str) -> bool:
    try:
        await db.push_sent.insert_one({"key": key, "created_at": datetime.now(timezone.utc)})
        return True
    except DuplicateKeyError:
        return False


# ---------- admin broadcast ----------
async def broadcast_admin_notification(title: str, body: str, tag: str = "info", exclude_uid: str | None = None) -> int:
    """Broadcast an admin announcement via Web Push to all subscribed users."""
    targets = set(await db.push_subscriptions.distinct("user_id"))
    if exclude_uid:
        targets.discard(exclude_uid)
    push_tag = f"4staff-admin-{tag or 'info'}"
    total_sent = 0
    for uid in targets:
        if not uid:
            continue
        try:
            total_sent += await send_to_user(str(uid), title, body, push_tag, "/")
        except Exception:
            logger.exception("admin broadcast push failed for %s", uid)
    return total_sent


# ---------- chat ----------
async def notify_chat(msg: dict) -> None:
    """New chat message → push to everyone who can read that channel (team: all, friends: who saved the sender's code)."""
    subscribed = set(await db.push_subscriptions.distinct("user_id"))
    if msg["channel"] == "team":
        targets = subscribed
    else:
        savers = await db.saved_friends.distinct("user_id", {"code": msg.get("sender_code")}) if msg.get("sender_code") else []
        targets = subscribed & set(savers)
    targets.discard(msg["sender_uid"])
    title = f"Czat: {msg['sender_name']}" if msg["channel"] == "team" else f"Znajomi: {msg['sender_name']}"
    for uid in targets:
        try:
            if (await user_settings(uid)).push_chat_messages:
                await send_to_user(uid, title, msg["text"], f"4staff-chat-{msg['channel']}", "/ekipa")
        except Exception:
            logger.exception("chat push failed for %s", uid)


# ---------- cron tick: shift reminders + schedule changes ----------
def _parse(iso: str, tz: ZoneInfo) -> datetime | None:
    try:
        dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=tz)


async def _refresh_schedule(uid: str, settings: Settings) -> None:
    before = (await db.schedule_diffs.find_one({"user_id": uid}, {"detected_at": 1}) or {}).get("detected_at", "")
    try:
        shifts = await gir.gir_call(uid, "GET", gir.SHIFTS_URL)
    except HTTPException as e:  # GIR down / PIN no longer valid: keep the last known schedule
        logger.info("push tick: GIR refresh skipped for %s (%s)", uid, e.detail)
        return
    diffs, detected_at = await detect(uid, shifts if isinstance(shifts, list) else [])
    if diffs and detected_at and detected_at != before and settings.push_schedule_diff:
        preview = " • ".join(f"{d['date'][8:10]}.{d['date'][5:7]}: {d['text']}" for d in diffs[:2])
        await send_to_user(uid, f"Zmiany w grafiku ({len(diffs)})", preview, "4staff-schedule-diff", "/")


async def tick_user(uid: str, now: datetime, tz: ZoneInfo) -> int:
    settings = await user_settings(uid)
    acc = await db.gir_accounts.find_one({"user_id": uid}, {"demo": 1})
    if not acc or acc.get("demo"):
        return 0
    snap = await db.schedule_snapshots.find_one({"user_id": uid}, {"_id": 0}) or {}
    updated = _parse(snap.get("updated_at", ""), timezone.utc)
    if "shifts" not in snap or not updated or now - updated > REFRESH_AFTER:
        await _refresh_schedule(uid, settings)
        snap = await db.schedule_snapshots.find_one({"user_id": uid}, {"_id": 0}) or {}
    if not settings.push_shift_reminder:
        return 0
    lead = timedelta(minutes=settings.push_reminder_minutes)
    overrides = {o["date"]: o for o in await db.live_overrides.find({"user_id": uid}, {"_id": 0}).to_list(500)}
    sent = 0
    for s in snap.get("shifts") or []:
        ov = overrides.get(s.get("start", "")[:10])
        if ov and ov.get("absent"):  # "Nie idę" → no reminder
            continue
        if ov:  # hours corrected on the live card
            s = {**s, "start": f"{s['start'][:10]}T{ov['start_time']}:00", "end": f"{s['start'][:10]}T{ov['end_time']}:00"}
        start = _parse(s.get("start", ""), tz)
        if not start or not (now < start <= now + lead):
            continue
        if await _once(f"shift:{uid}:{s['start']}"):
            end = _parse(s.get("end", ""), tz)
            body = f"{start:%d.%m} · {start:%H:%M}–{end:%H:%M}" if end else f"{start:%d.%m} · {start:%H:%M}"
            if s.get("job"):
                body += f" · {s['job']}"
            sent += await send_to_user(uid, "Zbliża się zmiana", body, f"shift_{s.get('id')}_{s['start']}", "/")
    return sent


async def run_tick() -> None:
    tz = ZoneInfo(os.environ.get("APP_TZ", "Europe/Warsaw"))
    now = datetime.now(tz)
    for uid in await db.push_subscriptions.distinct("user_id"):
        try:
            await tick_user(uid, now, tz)
        except Exception:
            logger.exception("push tick failed for %s", uid)
