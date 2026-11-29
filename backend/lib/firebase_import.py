"""One-off Firebase → MongoDB import (idempotent). Public data (shared schedules, chat) is imported directly;
per-user data (settings, share code, saved friends, notes, bingo) is staged in `fb_import` and claimed by the
owner when they prove who they are: connecting GIR Staff (employee id / name / GIR email) or a matching verified email.
Runs once automatically at startup when FIREBASE_SERVICE_ACCOUNT_JSON is set (marker in `meta`)."""

import logging
import os

from starlette.concurrency import run_in_threadpool

from lib.context import now_iso
from lib.db import db

logger = logging.getLogger(__name__)
APP_ID = "girstaff-counter-app"
MOODS = {"chill", "good", "neutral", "hard", "death", "burnout"}
FEATURE_KEYS = {"bonusesAndGroszki", "medicoverOption", "liveShiftCard", "copyScheduleText", "hidePayAmounts"}


def _read_firestore() -> dict:
    from lib.firestore_rest import FirestoreReader
    fs = FirestoreReader()
    base = f"artifacts/{APP_ID}"
    pub = f"{base}/public/data"
    data = {
        "schedules": fs.list_docs(f"{pub}/shared_schedules"),
        "team_chat": fs.list_docs(f"{pub}/team_chat_messages"),
        "friends_chat": fs.list_docs(f"{pub}/friends_chat_messages"),
        "auth": fs.auth_users(),
        "users": {},
    }
    for uid in fs.missing_doc_ids(f"{base}/users"):
        u = f"{base}/users/{uid}"
        creds = fs.get_doc(f"{u}/girstaff_auth/credentials") or {}
        data["users"][uid] = {
            "profile": fs.get_doc(f"{u}/app_state/profile") or {},
            "share": fs.get_doc(f"{u}/share_profile/settings") or {},
            "friends": fs.list_docs(f"{u}/saved_friends"),
            "gir_username": (creds.get("username") or creds.get("email") or ""),
        }
    return data


def _settings(p: dict) -> dict:
    out: dict = {}
    if isinstance(p.get("hourlyRate"), (int, float)):
        out["hourly_rate"] = float(p["hourlyRate"])
    if isinstance(p.get("monthlyBonuses"), dict):
        out["bonuses"] = {k: {kk: float(vv) for kk, vv in (v or {}).items() if kk in ("bonusZl", "groszki") and isinstance(vv, (int, float))}
                          for k, v in p["monthlyBonuses"].items() if isinstance(v, dict)}
    med = p.get("medicover") or {}
    if isinstance(med, dict):
        out["medicover_active"] = bool(med.get("active"))
        if med.get("pkg") in ("gofit", "fitmore"):
            out["medicover_pkg"] = med["pkg"]
    feats = p.get("features") or {}
    out["features"] = {k: bool(v) for k, v in feats.items() if k in FEATURE_KEYS and isinstance(v, bool)}
    return out


def _notes(notes: dict, bingo: dict) -> dict:
    out: dict = {}
    for day, n in (notes or {}).items():
        if not isinstance(n, dict) or len(day) != 10:
            continue
        out[day] = {"mood": n.get("mood") if n.get("mood") in MOODS else None, "text": str(n.get("text") or "")[:280],
                    "tags": [], "bingo": [25], "updated_at": n.get("updatedAt") or now_iso()}
    for day, nums in (bingo or {}).items():
        if len(day) != 10 or not isinstance(nums, list):
            continue
        clean = sorted({25, *[int(x) for x in nums if isinstance(x, (int, float)) and 1 <= int(x) <= 49]})
        out.setdefault(day, {"mood": None, "text": "", "tags": [], "updated_at": now_iso()})["bingo"] = clean
    return out


async def run_import(force: bool = False) -> dict:
    if not os.environ.get("FIREBASE_SERVICE_ACCOUNT_JSON"):
        return {"skipped": "no key"}
    if not force and await db.meta.find_one({"_id": "firebase_import"}):
        return {"skipped": "already imported"}
    data = await run_in_threadpool(_read_firestore)
    stats = {"schedules": 0, "chat": 0, "users": 0}

    # identity evidence per Firebase uid
    ev: dict[str, dict] = {}
    def e(uid: str) -> dict:
        return ev.setdefault(uid, {"emails": set(), "gir_usernames": set(), "employee_ids": set(), "names": set(), "codes": set()})
    for a in data["auth"]:
        if a.get("email") and a.get("emailVerified"):
            e(a["localId"])["emails"].add(a["email"].lower())
    for m in data["team_chat"] + data["friends_chat"]:
        if m.get("senderUid") and isinstance(m.get("senderId"), int) and m["senderId"] > 0:
            e(m["senderUid"])["employee_ids"].add(m["senderId"])
    for s in data["schedules"]:
        if s.get("ownerUid"):
            if s.get("name"):
                e(s["ownerUid"])["names"].add(s["name"].strip())
            e(s["ownerUid"])["codes"].add(s.get("code") or s["_id"])
    for uid, u in data["users"].items():
        p = u["profile"]
        gu = u["gir_username"] or ((p.get("girstaffCredentials") or {}).get("username") or "")
        if gu:
            e(uid)["gir_usernames"].add(gu.strip().lower())
        code = (u["share"].get("myCode") or (p.get("shareProfile") or {}).get("myCode") or "")
        if code:
            e(uid)["codes"].add(code)

    # public: shared schedules (only if not already present/claimed here)
    for s in data["schedules"]:
        code = (s.get("code") or s["_id"]).upper()
        if not s.get("shareEnabled", True) or await db.shared_schedules.find_one({"code": code}):
            continue
        await db.shared_schedules.insert_one({
            "code": code, "owner_id": f"fb:{s.get('ownerUid', '')}", "name": s.get("name") or "Znajomy",
            "share_pay": bool(s.get("sharePay")), "share_hours": bool(s.get("shareHours", True)),
            "hourly_rate": float(s["hourlyRate"]) if s.get("sharePay") and isinstance(s.get("hourlyRate"), (int, float)) else None,
            "shift_days": s.get("shiftDays") or [], "attendance": (s.get("attendanceRecords") or []) if s.get("shareHours", True) else [],
            "updated_at": s.get("updatedAt") or now_iso(), "imported": True,
        })
        stats["schedules"] += 1

    # public: chat (idempotent by id)
    for channel, msgs in (("team", data["team_chat"]), ("friends", data["friends_chat"])):
        for m in msgs:
            if not m.get("text"):
                continue
            r = await db.chat_messages.update_one({"id": f"fb-{m['_id']}"}, {"$setOnInsert": {
                "id": f"fb-{m['_id']}", "channel": channel, "sender_uid": f"fb:{m.get('senderUid', '')}",
                "sender_name": str(m.get("senderName") or "Pracownik")[:80], "sender_code": (m.get("senderCode") or "").upper(),
                "text": str(m["text"])[:300], "created_at": m.get("createdAt") or now_iso()}}, upsert=True)
            stats["chat"] += 1 if r.upserted_id else 0

    # per-user staging
    for uid in set(ev) | set(data["users"]):
        u = data["users"].get(uid, {"profile": {}, "share": {}, "friends": []})
        p = u["profile"]
        sp = u["share"] or p.get("shareProfile") or {}
        x = e(uid)
        doc = {
            "fb_uid": uid, "emails": sorted(x["emails"]), "gir_usernames": sorted(x["gir_usernames"]),
            "employee_ids": sorted(x["employee_ids"]), "names": sorted(x["names"]), "codes": sorted(c.upper() for c in x["codes"]),
            "share": {"code": (sp.get("myCode") or "").upper(), "enabled": bool(sp.get("shareEnabled")),
                      "share_pay": bool(sp.get("sharePay")), "share_hours": bool(sp.get("shareHours", True))},
            "settings": _settings(p), "notes": _notes(p.get("shiftNotes") or {}, p.get("shiftBingoByDate") or {}),
            "saved_friends": [{"code": (f.get("code") or f["_id"]).upper(), "name": f.get("name") or f["_id"], "added_at": f.get("addedAt") or now_iso()}
                              for f in u["friends"]],
            "updated_at": p.get("updatedAt") or sp.get("updatedAt") or "",
        }
        await db.fb_import.update_one({"fb_uid": uid}, {"$set": doc, "$setOnInsert": {"claimed_by": None}}, upsert=True)
        stats["users"] += 1

    await db.meta.update_one({"_id": "firebase_import"}, {"$set": {"done_at": now_iso(), **stats}}, upsert=True)
    logger.info("firebase import done: %s", stats)
    return stats


async def claim(member: dict, *, gir_email: str = "", employee_id: int | None = None, employee_name: str = "") -> int:
    """Attach every unclaimed Firebase identity that matches this verified person. Returns how many were claimed."""
    ors: list[dict] = []
    if member.get("email"):
        ors.append({"emails": member["email"].lower()})
    if gir_email:
        ors.append({"gir_usernames": gir_email.strip().lower()})
    if employee_id:
        ors.append({"employee_ids": int(employee_id)})
    if employee_name:
        ors.append({"names": employee_name.strip()})
    if not ors:
        return 0
    docs = await db.fb_import.find({"claimed_by": None, "$or": ors}, {"_id": 0}).sort("updated_at", 1).to_list(100)
    if not docs:
        return 0
    uid = member["user_id"]
    fb_ids = [f"fb:{d['fb_uid']}" for d in docs]
    codes = sorted({c for d in docs for c in d["codes"] + ([d["share"]["code"]] if d["share"]["code"] else [])})

    # adopt the old code most friends saved (so their lists keep working); alias the rest to it
    best = None
    if codes:
        counts = {c: await db.saved_friends.count_documents({"code": c}) + await db.fb_import.count_documents({"saved_friends.code": c}) for c in codes}
        best = max(codes, key=lambda c: (counts[c], c))
    profile = await db.profiles.find_one({"user_id": uid}, {"_id": 0}) or {}
    latest_share = next((d["share"] for d in reversed(docs) if d["share"]["code"]), {"enabled": True, "share_pay": False, "share_hours": True})
    if best:
        old_new = (profile.get("share") or {}).get("code")
        if old_new and old_new != best:
            await db.shared_schedules.delete_one({"code": old_new})
        share = {"code": best, "enabled": latest_share.get("enabled", True), "share_pay": latest_share.get("share_pay", False),
                 "share_hours": latest_share.get("share_hours", True), "last_sync": ""}
        await db.profiles.update_one({"user_id": uid}, {"$set": {"share": share}}, upsert=True)
        await db.shared_schedules.update_one({"code": best}, {"$set": {"owner_id": uid}})
        for c in codes:
            if c == best:
                continue
            async for sf in db.saved_friends.find({"code": c}):
                await db.saved_friends.update_one({"user_id": sf["user_id"], "code": best}, {"$setOnInsert": {**{k: v for k, v in sf.items() if k != "_id"}, "code": best}}, upsert=True)
            await db.saved_friends.delete_many({"code": c})
            await db.fb_import.update_many({"saved_friends.code": c}, {"$set": {"saved_friends.$[f].code": best}}, array_filters=[{"f.code": c}])
            await db.shared_schedules.delete_one({"code": c})
        await db.chat_messages.update_many({"sender_code": {"$in": codes}}, {"$set": {"sender_code": best}})

    # settings: newest Firebase settings, only fields the user hasn't set in 4Staff yet
    settings = {**{k: v for d in docs for k, v in d["settings"].items()}, **(profile.get("settings") or {})}
    await db.profiles.update_one({"user_id": uid}, {"$set": {"settings": settings}}, upsert=True)
    for d in docs:
        for f in d["saved_friends"]:
            if f["code"] not in codes:
                await db.saved_friends.update_one({"user_id": uid, "code": f["code"]},
                                                  {"$setOnInsert": {"user_id": uid, **f}}, upsert=True)
        for day, n in d["notes"].items():
            await db.shift_notes.update_one({"user_id": uid, "date": day}, {"$setOnInsert": {"user_id": uid, "date": day, **n}}, upsert=True)
    await db.chat_messages.update_many({"sender_uid": {"$in": fb_ids}}, {"$set": {"sender_uid": uid}})
    await db.shared_schedules.update_many({"owner_id": {"$in": fb_ids}}, {"$set": {"owner_id": uid}})
    await db.fb_import.update_many({"fb_uid": {"$in": [d["fb_uid"] for d in docs]}}, {"$set": {"claimed_by": uid, "claimed_at": now_iso()}})
    logger.info("firebase claim user=%s identities=%d code=%s", uid, len(docs), best)
    return len(docs)
