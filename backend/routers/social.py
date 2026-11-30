from datetime import date, datetime, timedelta, timezone
import random
import re
import unicodedata
import uuid
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query

from lib.auth import current_member
from lib.context import now_iso
from lib.dates import today_iso
from lib.db import db
from lib.webpush import notify_chat
from lib import gir
from models.staff import ChatIn, ChatMessage, ColleagueJobIn, ColleagueJobs, Favorites, Friend, FriendAdd, Settings, ShareProfile, ShareUpdate, ShiftNote

router = APIRouter()
DATE_Q = r"^\d{4}-\d{2}-\d{2}$"


# ---------- settings (rate, bonuses, medicover, feature flags, theme) ----------
@router.get("/settings", response_model=Settings)
async def get_settings(member: dict = Depends(current_member)):
    doc = await db.profiles.find_one({"user_id": member["user_id"]}, {"_id": 0})
    return Settings(**(doc or {}).get("settings", {}))


@router.put("/settings", response_model=Settings)
async def put_settings(body: Settings, member: dict = Depends(current_member)):
    await db.profiles.update_one({"user_id": member["user_id"]}, {"$set": {"settings": body.model_dump()}}, upsert=True)
    share = await _share(member["user_id"])
    if share.get("enabled"):
        await db.shared_schedules.update_one({"code": share["code"]},
                                             {"$set": {"hourly_rate": body.hourly_rate if share.get("share_pay") else None}})
    return body


# ---------- share profile (my code) ----------
def _code_for(name: str) -> str:
    clean = re.sub(r"[^A-Za-z]", "", unicodedata.normalize("NFD", name or "GIR").encode("ascii", "ignore").decode()).upper()[:6] or "GIR"
    return f"{clean}-{random.randint(1000, 9999)}"


async def _share(uid: str) -> dict:
    doc = await db.profiles.find_one({"user_id": uid}, {"_id": 0, "share": 1})
    return (doc or {}).get("share") or {}


async def _ensure_code(uid: str, name: str) -> dict:
    share = await _share(uid)
    if share.get("code"):
        return share
    for _ in range(20):
        code = _code_for(name)
        if not await db.profiles.find_one({"share.code": code}):
            break
    share = {"enabled": False, "share_pay": False, "share_hours": True, "share_notes": False, "code": code, "last_sync": ""}
    await db.profiles.update_one({"user_id": uid}, {"$set": {"share": share}}, upsert=True)
    return share


async def _display_name(uid: str) -> str:
    acc = await db.gir_accounts.find_one({"user_id": uid}, {"employee_name": 1})
    if acc and acc.get("employee_name"):
        return acc["employee_name"]
    u = await db.users.find_one({"user_id": uid}, {"name": 1})
    return (u or {}).get("name", "Pracownik")


async def _user_notes_dump(uid: str) -> list[dict]:
    rows = await db.shift_notes.find({"user_id": uid}, {"_id": 0, "user_id": 0}).sort("date", -1).to_list(500)
    return [ShiftNote(**r).model_dump() for r in rows]


async def sync_shared_notes(uid: str) -> None:
    """Aktualizuje notatki i bingo w snapshotcie znajomego, jeśli udostępnianie notatek jest włączone."""
    share = await _share(uid)
    if not share.get("enabled") or not share.get("code"):
        return
    notes = await _user_notes_dump(uid) if share.get("share_notes") else []
    await db.shared_schedules.update_one({"code": share["code"]}, {"$set": {"share_notes": bool(share.get("share_notes")), "notes": notes}})


async def sync_shared_schedule(uid: str, name: str, shift_days: list, attendance: list) -> None:
    """Server-side replacement for the client's syncMyScheduleToCloud()."""
    share = await _share(uid)
    if not share.get("enabled") or not share.get("code"):
        return
    settings = (await db.profiles.find_one({"user_id": uid}, {"settings": 1}) or {}).get("settings") or {}
    now = now_iso()
    acc = await db.gir_accounts.find_one({"user_id": uid}, {"employee_id": 1, "demo": 1}) or {}
    notes = await _user_notes_dump(uid) if share.get("share_notes") else []
    await db.shared_schedules.update_one({"code": share["code"]}, {"$set": {
        "code": share["code"], "owner_id": uid, "name": name or "Znajomy",
        "employee_id": None if acc.get("demo") else acc.get("employee_id"),
        "share_pay": bool(share.get("share_pay")), "share_hours": bool(share.get("share_hours", True)),
        "share_notes": bool(share.get("share_notes")),
        "hourly_rate": settings.get("hourly_rate", 31.40) if share.get("share_pay") else None,
        "shift_days": shift_days, "attendance": attendance if share.get("share_hours", True) else [],
        "notes": notes,
        "updated_at": now,
    }}, upsert=True)
    await db.profiles.update_one({"user_id": uid}, {"$set": {"share.last_sync": now}})


@router.get("/share", response_model=ShareProfile)
async def get_share(member: dict = Depends(current_member)):
    return ShareProfile(**await _ensure_code(member["user_id"], await _display_name(member["user_id"])))


@router.put("/share", response_model=ShareProfile)
async def put_share(body: ShareUpdate, member: dict = Depends(current_member)):
    uid = member["user_id"]
    share = await _ensure_code(uid, await _display_name(uid))
    share.update(body.model_dump())
    await db.profiles.update_one({"user_id": uid}, {"$set": {"share": share}})
    if not body.enabled:
        await db.shared_schedules.delete_one({"code": share["code"]})
    else:
        settings = (await db.profiles.find_one({"user_id": uid}, {"settings": 1}) or {}).get("settings") or {}
        notes = await _user_notes_dump(uid) if body.share_notes else []
        await db.shared_schedules.update_one({"code": share["code"]}, {
            "$set": {
                "share_pay": body.share_pay,
                "share_hours": body.share_hours,
                "share_notes": body.share_notes,
                "hourly_rate": settings.get("hourly_rate", 31.40) if body.share_pay else None,
                "notes": notes,
            },
            "$setOnInsert": {
                "code": share["code"], "owner_id": uid, "name": await _display_name(uid),
                "shift_days": [], "attendance": [], "updated_at": now_iso(),
            },
        }, upsert=True)
    return ShareProfile(**share)


@router.post("/share/regenerate", response_model=ShareProfile)
async def regenerate(member: dict = Depends(current_member)):
    uid = member["user_id"]
    share = await _share(uid)
    old = share.get("code")
    await db.profiles.update_one({"user_id": uid}, {"$unset": {"share.code": ""}})
    new = await _ensure_code(uid, await _display_name(uid))
    new.update({k: share.get(k, v) for k, v in (("enabled", False), ("share_pay", False), ("share_hours", True), ("share_notes", False))})
    await db.profiles.update_one({"user_id": uid}, {"$set": {"share": new}})
    if old:
        snap = await db.shared_schedules.find_one({"code": old}, {"_id": 0})
        await db.shared_schedules.delete_one({"code": old})
        if snap and new.get("enabled"):
            await db.shared_schedules.insert_one({**snap, "code": new["code"]})
    return ShareProfile(**new)


# ---------- saved friends ----------
FRIEND_FULL_NAME_BY_CODE = {"JAGODA-4253": "Jagoda Sitarska", "ALEKSA-2067": "Aleksandra Nowak", "WIKTOR-9784": "Wiktor Duda", "ZOFIAK-3480": "Zofia Koralewska"}


async def _full_name(code: str, name: str) -> str:
    if code.upper() in FRIEND_FULL_NAME_BY_CODE:
        return FRIEND_FULL_NAME_BY_CODE[code.upper()]
    parts = (name or "").split()
    if len(parts) != 1:
        return name or ""
    first = parts[0]
    cands = {f"{d['name'].capitalize()} {d['surname'].capitalize()}" for d in
             await db.colleague_names.find({"name": {"$regex": f"^{re.escape(first)}$", "$options": "i"}}, {"_id": 0}).to_list(20)}
    cands |= {a for a in gir.EMPLOYEE_ALIASES.values() if a.split()[0].lower() == first.lower()}
    return cands.pop() if len(cands) == 1 else name


async def _friend(code: str, saved_name: str, snap: dict | None) -> Friend:
    if not snap:
        return Friend(code=code, name=saved_name, full_name=await _full_name(code, saved_name), available=False)
    name = snap.get("name") or saved_name
    share_notes = bool(snap.get("share_notes"))
    return Friend(
        code=code, name=name, full_name=await _full_name(code, name), employee_id=snap.get("employee_id"),
        available=True, share_pay=snap.get("share_pay", False), share_hours=snap.get("share_hours", True),
        share_notes=share_notes, hourly_rate=snap.get("hourly_rate"), updated_at=snap.get("updated_at", ""),
        shift_days=snap.get("shift_days", []), attendance=snap.get("attendance", []),
        notes=snap.get("notes", []) if share_notes else [],
    )


@router.get("/friends", response_model=list[Friend])
async def list_friends(member: dict = Depends(current_member)):
    saved = await db.saved_friends.find({"user_id": member["user_id"]}, {"_id": 0}).sort("added_at", 1).to_list(200)
    snaps = {s["code"]: s for s in await db.shared_schedules.find({"code": {"$in": [f["code"] for f in saved]}}, {"_id": 0}).to_list(200)}
    return [await _friend(f["code"], f.get("name", f["code"]), snaps.get(f["code"])) for f in saved]


def _with_alias_names(segments) -> list:
    if not isinstance(segments, list):
        return []
    for seg in segments:
        for c in (seg or {}).get("Colleagues") or []:
            has_name = bool(str(c.get("Name") or "").strip() or str(c.get("Surname") or "").strip())
            c["Hidden"] = not has_name
            if not has_name and c.get("Id") in gir.EMPLOYEE_ALIASES:
                first, _, last = gir.EMPLOYEE_ALIASES[c["Id"]].partition(" ")
                c["Name"], c["Surname"] = first, last
                c["Alias"] = True
    return segments


@router.get("/friends/{code}/colleagues")
async def friend_colleagues(code: str, day: str = Query(pattern=DATE_Q), member: dict = Depends(current_member)):
    """Współpracownicy znajomego na dany dzień (korzysta z jego cache/konta GIR Staff)."""
    norm_code = code.strip().upper()
    saved = await db.saved_friends.find_one({"user_id": member["user_id"], "code": norm_code}, {"_id": 0})
    if not saved:
        raise HTTPException(status_code=404, detail="Nie masz tego znajomego na liście.")
    snap = await db.shared_schedules.find_one({"code": norm_code}, {"_id": 0, "owner_id": 1})
    if not snap or not snap.get("owner_id"):
        raise HTTPException(status_code=404, detail="Znajomy wyłączył udostępnianie.")

    friend_uid = snap["owner_id"]
    is_past = day < today_iso()
    cached = await db.colleagues_cache.find_one({"user_id": friend_uid, "day": day}, {"_id": 0, "segments": 1, "cached_at": 1})
    if cached and cached.get("segments"):
        if is_past:
            return _with_alias_names(cached["segments"])
        cached_at = cached.get("cached_at", "")
        if cached_at:
            try:
                age = datetime.now(timezone.utc) - datetime.fromisoformat(cached_at.replace("Z", "+00:00"))
                if age < timedelta(hours=6):
                    return _with_alias_names(cached["segments"])
            except ValueError:
                pass

    raw = await gir.gir_call(friend_uid, "GET", gir.COLLEAGUES_URL, params={"date": f"{day}T00:00:00.000Z"})
    res = _with_alias_names(raw)
    if isinstance(raw, list) and len(raw) > 0:
        await db.colleagues_cache.update_one(
            {"user_id": friend_uid, "day": day},
            {"$set": {"user_id": friend_uid, "day": day, "segments": raw, "cached_at": now_iso()}},
            upsert=True,
        )
    return res


# ---------- manual job of colleagues with a varying job (per day) ----------
def _check_day(day: str) -> str:
    try:
        date.fromisoformat(day)
    except ValueError:
        raise HTTPException(status_code=422, detail="Nieprawidłowa data")
    return day


async def _jobs(uid: str, day: str) -> ColleagueJobs:
    rows = await db.colleague_jobs.find({"user_id": uid, "date": day}, {"_id": 0}).to_list(100)
    return ColleagueJobs(day=day, jobs={str(r["colleague_id"]): r["job"] for r in rows})


@router.get("/colleague-jobs", response_model=ColleagueJobs)
async def get_colleague_jobs(day: str, member: dict = Depends(current_member)):
    return await _jobs(member["user_id"], _check_day(day))


@router.put("/colleague-jobs/{day}/{colleague_id}", response_model=ColleagueJobs)
async def put_colleague_job(day: str, colleague_id: int, body: ColleagueJobIn, member: dict = Depends(current_member)):
    uid, key = member["user_id"], {"user_id": member["user_id"], "date": _check_day(day), "colleague_id": colleague_id}
    if body.job is None:
        await db.colleague_jobs.delete_one(key)
    else:
        await db.colleague_jobs.update_one(key, {"$set": {**key, "job": body.job, "updated_at": now_iso()}}, upsert=True)
    return await _jobs(uid, day)


# ---------- favourite colleagues (★) ----------
async def _favs(uid: str) -> Favorites:
    doc = await db.profiles.find_one({"user_id": uid}, {"favorite_colleague_ids": 1}) or {}
    return Favorites(ids=sorted(doc.get("favorite_colleague_ids") or []))


@router.get("/favorites", response_model=Favorites)
async def get_favorites(member: dict = Depends(current_member)):
    return await _favs(member["user_id"])


@router.put("/favorites/{colleague_id}", response_model=Favorites)
async def add_favorite(colleague_id: int, member: dict = Depends(current_member)):
    await db.profiles.update_one({"user_id": member["user_id"]}, {"$addToSet": {"favorite_colleague_ids": colleague_id}}, upsert=True)
    return await _favs(member["user_id"])


@router.delete("/favorites/{colleague_id}", response_model=Favorites)
async def remove_favorite(colleague_id: int, member: dict = Depends(current_member)):
    await db.profiles.update_one({"user_id": member["user_id"]}, {"$pull": {"favorite_colleague_ids": colleague_id}})
    return await _favs(member["user_id"])


@router.post("/friends", response_model=Friend)
async def add_friend(body: FriendAdd, member: dict = Depends(current_member)):
    code = body.code.strip().upper()
    me = await _share(member["user_id"])
    if me.get("code") == code:
        raise HTTPException(status_code=422, detail="To jest Twój własny kod.")
    snap = await db.shared_schedules.find_one({"code": code}, {"_id": 0})
    if not snap:
        raise HTTPException(status_code=404, detail="Nie znaleziono aktywnego kodu. Poproś znajomego o włączenie udostępniania.")
    await db.saved_friends.update_one({"user_id": member["user_id"], "code": code},
                                      {"$setOnInsert": {"user_id": member["user_id"], "code": code, "name": snap.get("name", code),
                                                        "added_at": now_iso()}}, upsert=True)
    return await _friend(code, snap.get("name", code), snap)


@router.delete("/friends/{code}")
async def remove_friend(code: str, member: dict = Depends(current_member)):
    res = await db.saved_friends.delete_one({"user_id": member["user_id"], "code": code.upper()})
    if not res.deleted_count:
        raise HTTPException(status_code=404, detail="Nie ma takiego znajomego na liście.")
    return {"code": code.upper(), "deleted": True}


# ---------- chat (team = everyone, friends = me + saved friends) ----------
@router.get("/chat", response_model=list[ChatMessage])
async def get_chat(channel: Literal["team", "friends"] = "team", member: dict = Depends(current_member)):
    uid = member["user_id"]
    q: dict = {"channel": channel}
    if channel == "friends":
        codes = [f["code"] for f in await db.saved_friends.find({"user_id": uid}, {"code": 1}).to_list(200)]
        q["$or"] = [{"sender_uid": uid}, {"sender_code": {"$in": codes}}]
    docs = await db.chat_messages.find(q, {"_id": 0}).sort("created_at", -1).limit(100).to_list(100)
    return [ChatMessage(**d, mine=d["sender_uid"] == uid) for d in reversed(docs)]


@router.post("/chat", response_model=ChatMessage)
async def post_chat(body: ChatIn, background: BackgroundTasks, member: dict = Depends(current_member)):
    uid = member["user_id"]
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=422, detail="Wiadomość jest pusta.")
    share = await _share(uid)
    doc = {"id": str(uuid.uuid4()), "channel": body.channel, "sender_uid": uid, "sender_name": (await _display_name(uid))[:80],
           "sender_code": share.get("code", ""), "text": text[:300], "created_at": now_iso()}
    await db.chat_messages.insert_one(dict(doc))
    background.add_task(notify_chat, dict(doc))
    return ChatMessage(**doc, mine=True)