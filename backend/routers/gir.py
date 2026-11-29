import json
import uuid
from datetime import date
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query

from lib.audit import write_audit
from lib.auth import current_member
from lib.context import now_iso
from lib.dates import today_iso
from lib.db import db
from lib import gir
from lib.firebase_import import claim
from lib.schedule_diff import detect
from models.staff import DateResult, GirConnectIn, GirData, GirStatus, ShiftRequestsIn, ShiftRequestsOut
from routers.social import sync_shared_schedule

router = APIRouter(prefix="/gir")
DATE_Q = r"^\d{4}-\d{2}-\d{2}$"
DEMO = json.loads((Path(__file__).parent.parent / "data" / "demo.json").read_text())  # original buildDemoData()


def _status(acc: dict | None) -> GirStatus:
    if not acc:
        return GirStatus(connected=False, today=today_iso())
    return GirStatus(connected=True, demo=bool(acc.get("demo")), email=acc.get("email", ""), employee_id=acc.get("employee_id"),
                     employee_name=acc.get("employee_name", ""), connected_at=acc.get("connected_at", ""), today=today_iso())


async def _acc(uid: str) -> dict | None:
    return await db.gir_accounts.find_one({"user_id": uid}, {"_id": 0, "pin_enc": 0, "access_token": 0})


def _demo_colleagues(day: str) -> list:
    """Port of buildDemoColleagues()."""
    n = int(day[8:10])
    people = [{"Id": 2568, "ShiftStart": f"{day}T08:00:00", "ShiftEnd": f"{day}T16:00:00"},
              {"Id": 2300, "ShiftStart": f"{day}T10:00:00", "ShiftEnd": f"{day}T18:00:00"},
              {"Id": 115511, "Name": "JAGODA", "Surname": "SITARSKA", "ShiftStart": f"{day}T13:30:00", "ShiftEnd": f"{day}T21:00:00"}]
    if n % 2 == 0:
        people += [{"Id": 2287, "ShiftStart": f"{day}T12:00:00", "ShiftEnd": f"{day}T20:00:00"},
                   {"Id": 10001, "Name": "ANNA", "Surname": "NOWAK", "ShiftStart": f"{day}T14:00:00", "ShiftEnd": f"{day}T22:00:00"}]
    if n % 3 == 0:
        people.append({"Id": 10003, "Name": "ZOFIA", "Surname": "WIŚNIEWSKA", "ShiftStart": f"{day}T16:00:00", "ShiftEnd": f"{day}T22:00:00"})
    return [{"Id": 0, "StartDate": f"{day}T14:00:00", "EndDate": f"{day}T22:00:00",
             "UnitDescription": "103172 KFC Walbrzych Victoria", "Colleagues": people}]


def _with_alias_names(segments) -> list:
    """Original resolveColleagueName(): GIR hides some people (no Name/Surname) → name from EMPLOYEE_ALIASES and Hidden=True
    (yellow "Ukryty" badge). Image (GIR profile photo) is passed through unchanged."""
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


async def _remember_names(segments: list) -> None:
    """Known full names (for "Razem z Jagoda S." when a friend's profile has only a first name)."""
    seen = {}
    for seg in segments:
        for c in (seg or {}).get("Colleagues") or []:
            if not c.get("Hidden") and c.get("Id") is not None and c.get("Name") and c.get("Surname"):
                seen[c["Id"]] = (str(c["Name"]).strip(), str(c["Surname"]).strip())
    for cid, (name, surname) in seen.items():
        await db.colleague_names.update_one({"id": cid}, {"$set": {"id": cid, "name": name, "surname": surname}}, upsert=True)


@router.get("/colleagues")
async def colleagues(day: str = Query(pattern=DATE_Q), member: dict = Depends(current_member)):
    uid = member["user_id"]
    acc = await _acc(uid)
    if acc and acc.get("demo"):
        return _with_alias_names(_demo_colleagues(day))

    is_past = day < today_iso()
    if is_past:
        cached = await db.colleagues_cache.find_one({"user_id": uid, "day": day}, {"_id": 0, "segments": 1})
        if cached and cached.get("segments"):
            return _with_alias_names(cached["segments"])

    raw = await gir.gir_call(uid, "GET", gir.COLLEAGUES_URL, params={"date": f"{day}T00:00:00.000Z"})
    res = _with_alias_names(raw)

    if is_past and isinstance(raw, list) and len(raw) > 0:
        await db.colleagues_cache.update_one(
            {"user_id": uid, "day": day},
            {"$set": {"user_id": uid, "day": day, "segments": raw, "cached_at": now_iso()}},
            upsert=True,
        )
        await _remember_names(res)

    return res
