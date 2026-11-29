import json
import uuid
from datetime import date
from pathlib import Path
from datetime import date, datetime, timezone, timedelta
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
    """Original resolveColleagueName(): GIR hides some people (no Name/Surname) -> name from EMPLOYEE_ALIASES and Hidden=True."""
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


@router.post("/demo", response_model=GirStatus)
async def start_demo(member: dict = Depends(current_member)):
    """Original startDemoMode(): sample schedule, hours and requests, nothing is sent to GIR."""
    uid = member["user_id"]
    if await db.gir_accounts.find_one({"user_id": uid, "demo": {"$ne": True}}):
        raise HTTPException(status_code=409, detail="Masz połączone konto GIR Staff — odłącz je, aby włączyć tryb demo.")
    await db.gir_accounts.update_one({"user_id": uid}, {"$set": {
        "user_id": uid, "demo": True, "email": "demo", "employee_id": 91335,
        "employee_name": gir.EMPLOYEE_ALIASES[91335], "connected_at": now_iso()}}, upsert=True)
    await db.demo_requests.delete_many({"user_id": uid})
    await db.demo_requests.insert_many([{**r, "user_id": uid} for r in DEMO["requests"]])
    return _status(await _acc(uid))


@router.get("/status", response_model=GirStatus)
async def status(member: dict = Depends(current_member)):
    return _status(await _acc(member["user_id"]))


@router.post("/connect", response_model=GirStatus)
async def connect(body: GirConnectIn, member: dict = Depends(current_member)):
    email = body.email.strip()
    tok = await gir.gir_login(email, body.pin)
    await db.gir_accounts.delete_one({"user_id": member["user_id"], "demo": True})
    await db.demo_requests.delete_many({"user_id": member["user_id"]})
    acc = await gir.save_account(member["user_id"], email, body.pin, tok)
    await write_audit(member, "gir.connect", "gir_account", member["user_id"], f"Połączono GIR Staff ({email})")
    imported = await claim(member, gir_email=email, employee_id=acc["employee_id"], employee_name=acc["employee_name"])
    return GirStatus(connected=True, email=email, employee_id=acc["employee_id"], employee_name=acc["employee_name"],
                     connected_at=acc["connected_at"], today=today_iso(), imported_identities=imported)


@router.delete("/connect", response_model=GirStatus)
async def disconnect(member: dict = Depends(current_member)):
    await db.gir_accounts.delete_one({"user_id": member["user_id"]})
    await db.demo_requests.delete_many({"user_id": member["user_id"]})
    await write_audit(member, "gir.disconnect", "gir_account", member["user_id"], "Odłączono GIR Staff")
    return GirStatus(connected=False, today=today_iso())


@router.get("/data", response_model=GirData)
async def data(date_from: str | None = Query(default=None, pattern=DATE_Q), member: dict = Depends(current_member)):
    """Schedule + attendance history (original fetchLiveGirstaffData). Default: from the 1st of last month."""
    if not date_from:
        t = date.fromisoformat(today_iso())
        y, m = (t.year, t.month - 1) if t.month > 1 else (t.year - 1, 12)
        date_from = f"{y}-{m:02d}-01"
    uid = member["user_id"]
    acc = await _acc(uid)
    if acc and acc.get("demo"):
        pending = await db.schedule_diffs.find_one({"user_id": uid}, {"_id": 0}) or {}
        return GirData(shift_days=DEMO["shift_days"], attendance=DEMO["attendance"], employee_name=acc["employee_name"], fetched_at=now_iso(),
                       schedule_diffs=[d for d in pending.get("diffs", []) if d["date"] >= today_iso()], diffs_detected_at=pending.get("detected_at", ""))
    shifts = await gir.gir_call(uid, "GET", gir.SHIFTS_URL)
    attendance = await gir.gir_call(uid, "GET", gir.ATTENDANCE_URL, params={"dateFrom": f"{date_from}T00:00:00.000Z"})
    acc = await gir.get_account(uid)
    shift_days = shifts if isinstance(shifts, list) else []
    diffs, detected_at = await detect(uid, shift_days)
    out = GirData(shift_days=shift_days, attendance=attendance if isinstance(attendance, list) else [],
                  employee_name=acc.get("employee_name", ""), fetched_at=now_iso(), schedule_diffs=diffs, diffs_detected_at=detected_at)
    await sync_shared_schedule(uid, out.employee_name, out.shift_days, out.attendance)
    return out


@router.post("/schedule-diffs/dismiss")
async def dismiss_diffs(member: dict = Depends(current_member)):
    await db.schedule_diffs.delete_one({"user_id": member["user_id"]})
    return {"dismissed": True}


@router.get("/requests")
async def list_requests(date_from: str = Query(pattern=DATE_Q), date_to: str = Query(pattern=DATE_Q),
                        member: dict = Depends(current_member)):
    acc = await _acc(member["user_id"])
    if acc and acc.get("demo"):
        q = {"user_id": member["user_id"], "BusinessDate": {"$gte": date_from, "$lte": f"{date_to}T23:59:59"}}
        return await db.demo_requests.find(q, {"_id": 0, "user_id": 0}).to_list(500)
    res = await gir.gir_call(member["user_id"], "GET", gir.SHIFT_REQUESTS_URL,
                             params={"dateFrom": f"{date_from}T00:00:00.000Z", "dateTo": f"{date_to}T23:59:59.000Z"})
    return res if isinstance(res, list) else []


@router.post("/requests", response_model=ShiftRequestsOut)
async def send_requests(body: ShiftRequestsIn, member: dict = Depends(current_member)):
    """One GIR NewShiftRequest per selected date (original sendShiftRequests). Idempotent per client_key."""
    uid = member["user_id"]
    prev = await db.request_batches.find_one({"user_id": uid, "client_key": body.client_key}, {"_id": 0})
    if prev:
        return ShiftRequestsOut(**prev["result"])
    for d in body.dates:
        try:
            date.fromisoformat(d)
        except ValueError:
            raise HTTPException(status_code=422, detail=f"Nieprawidłowa data: {d}")
    acc = await gir.get_account(uid)
    demo = bool(acc.get("demo"))
    today = today_iso()
    results: list[DateResult] = []
    for d in sorted(set(body.dates)):
        payload = {
            "EmployeeId": int(acc.get("employee_id") or 0), "BusinessDate": f"{d}T00:00:00.000Z",
            "TypeOfRequest": body.type_code, "ShiftRequestDate": f"{today}T00:00:00.000Z",
            "ReasonRequest": body.reason.strip(), "State": 0, "IsScheduledShifts": False, "IsNew": True,
        }
        if demo:
            payload["BusinessDate"] = f"{d}T00:00:00"
            await db.demo_requests.delete_many({"user_id": uid, "BusinessDate": {"$regex": f"^{d}"}})
            await db.demo_requests.insert_one({**payload, "user_id": uid})
            results.append(DateResult(date=d, ok=True))
            continue
        try:
            await gir.gir_call(uid, "POST", gir.NEW_REQUEST_URL, json_body=payload)
            results.append(DateResult(date=d, ok=True))
        except HTTPException as e:
            results.append(DateResult(date=d, ok=False, error=str(e.detail)))
    ok = sum(r.ok for r in results)
    out = ShiftRequestsOut(results=results, ok_count=ok, error_count=len(results) - ok)
    await db.request_batches.insert_one({"id": str(uuid.uuid4()), "user_id": uid, "client_key": body.client_key,
                                         "result": out.model_dump(), "created_at": now_iso()})
    await write_audit(member, "gir.request.create", "shift_request", body.client_key,
                      f"Wysłano {ok}/{len(results)} requestów ({body.type_code})", None,
                      {"dates": body.dates, "type": body.type_code, "reason": body.reason})
    return out


@router.delete("/requests/{day}")
async def delete_request(day: str, member: dict = Depends(current_member)):
    try:
        date.fromisoformat(day)
    except ValueError:
        raise HTTPException(status_code=422, detail="Nieprawidłowa data")
    acc = await _acc(member["user_id"])
    if acc and acc.get("demo"):
        await db.demo_requests.delete_many({"user_id": member["user_id"], "BusinessDate": {"$regex": f"^{day}"}})
        return {"date": day, "deleted": True}
    await gir.gir_call(member["user_id"], "DELETE", gir.REMOVE_REQUEST_URL, params={"date": f"{day}T00:00:00.000Z"})
    await write_audit(member, "gir.request.delete", "shift_request", day, f"Usunięto request z {day}")
    return {"date": day, "deleted": True}


@router.get("/colleagues")
async def colleagues(day: str = Query(pattern=DATE_Q), member: dict = Depends(current_member)):
    uid = member["user_id"]
    acc = await _acc(uid)
    if acc and acc.get("demo"):
        return _with_alias_names(_demo_colleagues(day))

    @router.get("/colleagues")
async def colleagues(day: str = Query(pattern=DATE_Q), member: dict = Depends(current_member)):
    uid = member["user_id"]
    acc = await _acc(uid)
    if acc and acc.get("demo"):
        return _with_alias_names(_demo_colleagues(day))

    is_past = day < today_iso()
    cached = await db.colleagues_cache.find_one({"user_id": uid, "day": day}, {"_id": 0, "segments": 1, "cached_at": 1})
    if cached and cached.get("segments"):
        if is_past:
            return _with_alias_names(cached["segments"])
        # Dla dzisiejszych i przyszłych zmian trzymamy cache przez 6 godzin
        cached_at = cached.get("cached_at", "")
        if cached_at:
            try:
                age = datetime.now(timezone.utc) - datetime.fromisoformat(cached_at.replace("Z", "+00:00"))
                if age < timedelta(hours=6):
                    return _with_alias_names(cached["segments"])
            except ValueError:
                pass

    raw = await gir.gir_call(uid, "GET", gir.COLLEAGUES_URL, params={"date": f"{day}T00:00:00.000Z"})
    res = _with_alias_names(raw)

    if isinstance(raw, list) and len(raw) > 0:
        await db.colleagues_cache.update_one(
            {"user_id": uid, "day": day},
            {"$set": {"user_id": uid, "day": day, "segments": raw, "cached_at": now_iso()}},
            upsert=True,
        )
        await _remember_names(res)

    return res
