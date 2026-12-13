"""Live shift card state: hour corrections, "Nie idę" and hand-added shifts. Server-side so every device agrees."""

from pydantic import BaseModel, Field
from datetime import date

from fastapi import APIRouter, Depends, HTTPException

from lib.auth import current_member
from lib.context import now_iso
from lib.db import db
from models.staff import LiveOverride, LiveOverrideIn, LiveState, ManualShift, ManualShiftIn

router = APIRouter(prefix="/live")


def _day(day: str) -> str:
    try:
        date.fromisoformat(day)
    except ValueError:
        raise HTTPException(status_code=422, detail="Nieprawidłowa data")
    return day


async def live_state(uid: str) -> LiveState:
    ov = await db.live_overrides.find({"user_id": uid}, {"_id": 0, "user_id": 0, "updated_at": 0}).sort("date", 1).to_list(500)
    ms = await db.manual_shifts.find({"user_id": uid}, {"_id": 0, "user_id": 0, "updated_at": 0}).sort("date", 1).to_list(200)
    return LiveState(overrides=[LiveOverride(**o) for o in ov], manual=[ManualShift(**m) for m in ms])


@router.get("", response_model=LiveState)
async def get_live(member: dict = Depends(current_member)):
    return await live_state(member["user_id"])


@router.put("/overrides/{day}", response_model=LiveState)
async def put_override(day: str, body: LiveOverrideIn, member: dict = Depends(current_member)):
    uid = member["user_id"]
    await db.live_overrides.update_one({"user_id": uid, "date": _day(day)},
                                       {"$set": {**body.model_dump(), "user_id": uid, "date": day, "updated_at": now_iso()}}, upsert=True)
    return await live_state(uid)


@router.delete("/overrides/{day}", response_model=LiveState)
async def delete_override(day: str, member: dict = Depends(current_member)):
    await db.live_overrides.delete_one({"user_id": member["user_id"], "date": _day(day)})
    return await live_state(member["user_id"])


@router.put("/manual/{day}", response_model=LiveState)
async def put_manual(day: str, body: ManualShiftIn, member: dict = Depends(current_member)):
    uid = member["user_id"]
    doc = {**body.model_dump(), "label": (body.label.strip() or "ZASTĘPSTWO").upper()}
    await db.manual_shifts.update_one({"user_id": uid, "date": _day(day)},
                                      {"$set": {**doc, "user_id": uid, "date": day, "updated_at": now_iso()}}, upsert=True)
    await db.live_overrides.delete_one({"user_id": uid, "date": day, "absent": True})  # adding a shift cancels "Nie idę"
    return await live_state(uid)


@router.delete("/manual", response_model=LiveState)
async def clear_manual(member: dict = Depends(current_member)):
    uid = member["user_id"]
    await db.manual_shifts.delete_many({"user_id": uid})
    return await live_state(uid)


@router.delete("/manual/{day}", response_model=LiveState)
async def delete_manual(day: str, member: dict = Depends(current_member)):
    uid = member["user_id"]
    res = await db.manual_shifts.delete_one({"user_id": uid, "date": _day(day)})
    if not res.deleted_count:
        raise HTTPException(status_code=404, detail="Nie ma ręcznej zmiany tego dnia.")
    await db.live_overrides.delete_one({"user_id": uid, "date": day})
    return await live_state(uid)


class BannerIn(BaseModel):
    text: str = Field(default="", max_length=280)


class BannerOut(BaseModel):
    text: str = ""
    can_edit: bool = False
    updated_at: str = ""


async def _is_banner_admin(uid: str) -> bool:
    gir = await db.gir_accounts.find_one({"user_id": uid}, {"_id": 0, "employee_name": 1, "email": 1})
    name = (gir or {}).get("employee_name", "").strip().lower()
    return name == "wiktor przeorek"


@router.get("/banner", response_model=BannerOut)
async def get_banner(member: dict = Depends(current_member)):
    doc = await db.global_banner.find_one({"_id": "main"})
    can_edit = await _is_banner_admin(member["user_id"])
    return BannerOut(
        text=(doc or {}).get("text", ""),
        can_edit=can_edit,
        updated_at=(doc or {}).get("updated_at", ""),
    )


@router.put("/banner", response_model=BannerOut)
async def put_banner(body: BannerIn, member: dict = Depends(current_member)):
    uid = member["user_id"]
    if not await _is_banner_admin(uid):
        raise HTTPException(status_code=403, detail="Tylko administrator może edytować ten kafelek.")
    clean = body.text.strip()
    ts = now_iso()
    await db.global_banner.update_one(
        {"_id": "main"},
        {"$set": {"text": clean, "updated_at": ts, "updated_by": uid}},
        upsert=True,
    )
    return BannerOut(text=clean, can_edit=True, updated_at=ts)
