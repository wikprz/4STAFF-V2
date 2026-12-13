"""Admin endpoints: global changelog, crew codes, bingo editor and broadcast notifications."""

from datetime import datetime, timezone
import os
from uuid import uuid4
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field

from lib.auth import current_member
from lib.context import now_iso
from lib.db import db
from lib.webpush import broadcast_admin_notification

router = APIRouter(prefix="/admin")
changelog_router = APIRouter(prefix="/changelog")
notifications_router = APIRouter(prefix="/notifications")

# Możesz też nadpisać przez zmienną środowiskową ADMIN_EMAILS="mail1@...,mail2@..."
_ENV_EMAILS = [
    e.strip().lower()
    for e in os.environ.get("ADMIN_EMAILS", "").split(",")
    if e.strip()
]

DEFAULT_ADMIN_EMAILS: list[str] = [
    "wiktorprzeorek2@gmail.com",
    *_ENV_EMAILS,
]


class ChangelogCreateIn(BaseModel):
    version: str = Field(..., min_length=1, max_length=40)
    title: str = Field(..., min_length=1, max_length=140)
    notes: str = Field(..., min_length=1, max_length=4000)


class ChangelogItemOut(BaseModel):
    id: str
    version: str
    title: str
    notes: str
    createdAt: str
    date: str


class CrewShiftItem(BaseModel):
    date: str
    start: str = ""
    end: str = ""
    station: str = ""
    label: str = ""


class CrewMemberOut(BaseModel):
    user_id: str
    name: str
    email: str = ""
    code: str = ""
    available: bool = True
    shifts_count: int = 0
    total_hours: float = 0.0
    stations: list[str] = []
    shifts: list[CrewShiftItem] = []


class BingoTileIn(BaseModel):
    id: str | None = None
    index: int = Field(0, ge=0)
    text: str = Field(..., min_length=1, max_length=240)
    completed: bool = False
    category: str = Field("ekipa", max_length=60)


class BingoTileOut(BaseModel):
    id: str
    index: int
    text: str
    completed: bool
    category: str


class BingoSaveIn(BaseModel):
    tiles: list[BingoTileIn]


class NotificationCreateIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=140)
    message: str = Field(..., min_length=1, max_length=1000)
    tag: str = Field("info", max_length=30)


class NotificationOut(BaseModel):
    id: str
    title: str
    message: str
    tag: str
    createdAt: str


async def _is_admin(member: dict) -> bool:
    uid = member["user_id"]
    claims = member.get("claims") or {}
    claim_email = str(claims.get("email") or "").strip().lower()

    gir = await db.gir_accounts.find_one({"user_id": uid}, {"_id": 0, "employee_name": 1, "email": 1})
    gir_email = str((gir or {}).get("email") or "").strip().lower()
    emp_name = str((gir or {}).get("employee_name") or "").strip().lower()

    user_doc = await db.users.find_one({"user_id": uid}, {"_id": 0, "email": 1})
    user_email = str((user_doc or {}).get("email") or "").strip().lower()

    allowed_emails = {e.strip().lower() for e in DEFAULT_ADMIN_EMAILS if e.strip()}
    if claim_email and claim_email in allowed_emails:
        return True
    if gir_email and gir_email in allowed_emails:
        return True
    if user_email and user_email in allowed_emails:
        return True
    if emp_name == "wiktor przeorek":
        return True
    return False


async def _require_admin(member: dict = Depends(current_member)) -> dict:
    if not await _is_admin(member):
        raise HTTPException(status_code=403, detail="Brak uprawnień administratora.")
    return member


def _parse_hhmm_hours(start: str, end: str) -> float:
    try:
        sh, sm = [int(x) for x in start.strip().split(":")[:2]]
        eh, em = [int(x) for x in end.strip().split(":")[:2]]
        start_m = sh * 60 + sm
        end_m = eh * 60 + em
        if end_m < start_m:
            end_m += 24 * 60
        return max(0.0, (end_m - start_m) / 60.0)
    except Exception:
        return 0.0


@changelog_router.get("", response_model=list[ChangelogItemOut])
async def list_changelog(_member: dict = Depends(current_member)):
    docs = await db.changelog_entries.find({}, {"_id": 0}).sort("created_at_ts", -1).to_list(100)
    out: list[ChangelogItemOut] = []
    for d in docs:
        out.append(
            ChangelogItemOut(
                id=str(d.get("id") or ""),
                version=str(d.get("version") or "next"),
                title=str(d.get("title") or ""),
                notes=str(d.get("notes") or ""),
                createdAt=str(d.get("createdAt") or ""),
                date=str(d.get("date") or d.get("createdAt") or ""),
            )
        )
    return out


@router.post("/changelog", response_model=ChangelogItemOut)
async def create_changelog(body: ChangelogCreateIn, admin: dict = Depends(_require_admin)):
    now_dt = datetime.now(timezone.utc)
    day_str = now_dt.strftime("%Y-%m-%d")
    item = {
        "id": uuid4().hex[:12],
        "version": body.version.strip(),
        "title": body.title.strip(),
        "notes": body.notes.strip(),
        "createdAt": day_str,
        "date": day_str,
        "created_at_ts": now_dt.timestamp(),
        "created_by": admin["user_id"],
        "updated_at": now_iso(),
    }
    await db.changelog_entries.insert_one(item)
    return ChangelogItemOut(**{k: v for k, v in item.items() if k in ChangelogItemOut.model_fields})


@router.delete("/changelog/{entry_id}")
async def delete_changelog(entry_id: str, _admin: dict = Depends(_require_admin)):
    res = await db.changelog_entries.delete_one({"id": entry_id})
    if not res.deleted_count:
        raise HTTPException(status_code=404, detail="Nie znaleziono wpisu.")
    return {"deleted": True, "id": entry_id}


@router.get("/crew", response_model=list[CrewMemberOut])
async def get_admin_crew(_admin: dict = Depends(_require_admin)):
    """Zwraca listę członków ekipy wraz z kodami udostępniania, zmianami i stanowiskami z bazy."""
    gir_docs = await db.gir_accounts.find({}, {"_id": 0}).to_list(500)
    snapshots = await db.schedule_snapshots.find({}, {"_id": 0}).to_list(500)
    profiles = await db.profiles.find({}, {"_id": 0}).to_list(500)
    jobs_docs = await db.colleague_jobs.find({}, {"_id": 0}).to_list(5000)

    snap_by_uid = {s.get("user_id"): s for s in snapshots if s.get("user_id")}
    prof_by_uid = {p.get("user_id"): p for p in profiles if p.get("user_id")}

    jobs_by_uid: dict[str, list[dict]] = {}
    for j in jobs_docs:
        u = j.get("user_id")
        if u:
            jobs_by_uid.setdefault(u, []).append(j)

    all_uids = sorted(
        set(snap_by_uid.keys())
        | {g.get("user_id") for g in gir_docs if g.get("user_id")}
        | set(prof_by_uid.keys())
    )
    gir_by_uid = {g.get("user_id"): g for g in gir_docs if g.get("user_id")}

    result: list[CrewMemberOut] = []
    for uid in all_uids:
        gir = gir_by_uid.get(uid) or {}
        snap = snap_by_uid.get(uid) or {}
        prof = prof_by_uid.get(uid) or {}

        name = (
            str(gir.get("employee_name") or "").strip()
            or str(prof.get("name") or prof.get("display_name") or "").strip()
            or str(gir.get("email") or "").strip()
            or uid
        )
        email = str(gir.get("email") or "").strip()
        share = prof.get("share") if isinstance(prof.get("share"), dict) else {}
        code = str(
            share.get("code")
            or prof.get("share_code")
            or prof.get("code")
            or gir.get("share_code")
            or gir.get("code")
            or ""
        ).strip()

        raw_days = snap.get("days") or snap.get("shift_days") or []
        shifts_out: list[CrewShiftItem] = []
        stations_set: set[str] = set()
        total_hours = 0.0

        if isinstance(raw_days, list):
            for d in raw_days:
                if not isinstance(d, dict):
                    continue
                day_val = str(d.get("date") or d.get("BusinessDate") or "")
                raw_shifts = d.get("Shifts") or d.get("shifts") or []
                if isinstance(raw_shifts, list):
                    for s in raw_shifts:
                        if not isinstance(s, dict):
                            continue
                        start_s = str(s.get("start") or s.get("StartTime") or s.get("from") or "")
                        end_s = str(s.get("end") or s.get("EndTime") or s.get("to") or "")
                        station_s = str(
                            s.get("station")
                            or s.get("position")
                            or s.get("job")
                            or s.get("JobName")
                            or s.get("Role")
                            or ""
                        ).strip()
                        label_s = str(s.get("label") or s.get("title") or "").strip()
                        if station_s:
                            stations_set.add(station_s)
                        total_hours += _parse_hhmm_hours(start_s, end_s)
                        shifts_out.append(
                            CrewShiftItem(
                                date=day_val,
                                start=start_s,
                                end=end_s,
                                station=station_s,
                                label=label_s,
                            )
                        )

        for j in jobs_by_uid.get(uid, []):
            st = str(j.get("job") or j.get("station") or j.get("position") or "").strip()
            if st:
                stations_set.add(st)

        result.append(
            CrewMemberOut(
                user_id=uid,
                name=name,
                email=email,
                code=code,
                available=bool(shifts_out or gir),
                shifts_count=len(shifts_out),
                total_hours=round(total_hours, 2),
                stations=sorted(stations_set),
                shifts=shifts_out,
            )
        )

    result.sort(key=lambda m: m.name.lower())
    return result


@router.get("/bingo", response_model=list[BingoTileOut])
async def get_admin_bingo(_admin: dict = Depends(_require_admin)):
    """Zwraca listę pól Bingo z MongoDB."""
    docs = await db.bingo_items.find({}, {"_id": 0}).sort("index", 1).to_list(200)
    out: list[BingoTileOut] = []
    for i, d in enumerate(docs):
        out.append(
            BingoTileOut(
                id=str(d.get("id") or f"tile-{i}"),
                index=int(d.get("index") if d.get("index") is not None else i),
                text=str(d.get("text") or ""),
                completed=bool(d.get("completed")),
                category=str(d.get("category") or "ekipa"),
            )
        )
    return out


@router.put("/bingo", response_model=list[BingoTileOut])
async def save_admin_bingo(body: BingoSaveIn, admin: dict = Depends(_require_admin)):
    """Nadpisuje zestaw pól Bingo w MongoDB."""
    normalized: list[dict] = []
    for idx, t in enumerate(body.tiles):
        text_clean = t.text.strip()
        if not text_clean:
            continue
        normalized.append(
            {
                "id": (t.id or uuid4().hex[:10]).strip(),
                "index": idx,
                "text": text_clean,
                "completed": bool(t.completed),
                "category": (t.category or "ekipa").strip() or "ekipa",
                "updated_by": admin["user_id"],
                "updated_at": now_iso(),
            }
        )

    await db.bingo_items.delete_many({})
    if normalized:
        await db.bingo_items.insert_many(normalized)

    return [
        BingoTileOut(
            id=item["id"],
            index=item["index"],
            text=item["text"],
            completed=item["completed"],
            category=item["category"],
        )
        for item in normalized
    ]


# --- Publiczne powiadomienia dla każdego zalogowanego użytkownika ---

@notifications_router.get("", response_model=list[NotificationOut])
async def list_user_notifications(member: dict = Depends(current_member)):
    """Zwraca globalne powiadomienia od admina, których użytkownik jeszcze nie zamknął krzyżykiem."""
    uid = member["user_id"]
    docs = (
        await db.broadcast_notifications.find(
            {"dismissed_by": {"$ne": uid}},
            {"_id": 0},
        )
        .sort("created_at_ts", -1)
        .to_list(20)
    )
    return [
        NotificationOut(
            id=str(d.get("id") or ""),
            title=str(d.get("title") or ""),
            message=str(d.get("message") or ""),
            tag=str(d.get("tag") or "info"),
            createdAt=str(d.get("createdAt") or ""),
        )
        for d in docs
    ]


@notifications_router.post("/{notif_id}/dismiss")
async def dismiss_user_notification(
    notif_id: str, member: dict = Depends(current_member)
):
    """Oznacza powiadomienie jako ukryte dla bieżącego użytkownika."""
    uid = member["user_id"]
    await db.broadcast_notifications.update_one(
        {"id": notif_id},
        {"$addToSet": {"dismissed_by": uid}},
    )
    return {"dismissed": True, "id": notif_id}


@notifications_router.post("/dismiss-all")
async def dismiss_all_user_notifications(member: dict = Depends(current_member)):
    """Ukrywa wszystkie bieżące powiadomienia dla danego użytkownika."""
    uid = member["user_id"]
    await db.broadcast_notifications.update_many(
        {"dismissed_by": {"$ne": uid}},
        {"$addToSet": {"dismissed_by": uid}},
    )
    return {"dismissed": True}


# --- Zarządzanie powiadomieniami w Panelu Admina ---

@router.get("/notifications", response_model=list[NotificationOut])
async def list_admin_notifications(_admin: dict = Depends(_require_admin)):
    """Zwraca wysłane powiadomienia z MongoDB."""
    docs = (
        await db.broadcast_notifications.find({}, {"_id": 0})
        .sort("created_at_ts", -1)
        .to_list(100)
    )
    return [
        NotificationOut(
            id=str(d.get("id") or ""),
            title=str(d.get("title") or ""),
            message=str(d.get("message") or ""),
            tag=str(d.get("tag") or "info"),
            createdAt=str(d.get("createdAt") or ""),
        )
        for d in docs
    ]


@router.post("/notifications", response_model=NotificationOut)
async def create_admin_notification(
    body: NotificationCreateIn,
    background: BackgroundTasks,
    admin: dict = Depends(_require_admin),
):
    """Tworzy nowe powiadomienie dla ekipy w MongoDB oraz rozsyła Web Push."""
    now_dt = datetime.now(timezone.utc)
    clean_title = body.title.strip()
    clean_msg = body.message.strip()
    clean_tag = (body.tag or "info").strip().lower()

    item = {
        "id": uuid4().hex[:12],
        "title": clean_title,
        "message": clean_msg,
        "tag": clean_tag,
        "createdAt": now_dt.strftime("%Y-%m-%d %H:%M"),
        "created_at_ts": now_dt.timestamp(),
        "created_by": admin["user_id"],
        "dismissed_by": [],
        "updated_at": now_iso(),
    }
    await db.broadcast_notifications.insert_one(item)
    background.add_task(broadcast_admin_notification, clean_title, clean_msg, clean_tag)

    return NotificationOut(
        id=item["id"],
        title=item["title"],
        message=item["message"],
        tag=item["tag"],
        createdAt=item["createdAt"],
    )


@router.delete("/notifications/{notif_id}")
async def delete_admin_notification(
    notif_id: str, _admin: dict = Depends(_require_admin)
):
    """Usuwa powiadomienie z MongoDB."""
    res = await db.broadcast_notifications.delete_one({"id": notif_id})
    if not res.deleted_count:
        raise HTTPException(status_code=404, detail="Nie znaleziono powiadomienia.")
    return {"deleted": True, "id": notif_id}
