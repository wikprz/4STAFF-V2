"""Server-side GIR Staff (gotogir.com) client. Credentials are stored encrypted; the access token is
refreshed by re-logging in with the stored email + PIN whenever GIR answers 401 or the token expired."""

import asyncio
import base64
import json
import logging
import os
import time

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException

from lib.context import now_iso
from lib.db import db

logger = logging.getLogger(__name__)

TOKEN_URL = "https://gotogir.com/IS/connect/token"
SHIFTS_URL = "https://gotogir.com/v5/api/ShiftStaff/Shifts"
ATTENDANCE_URL = "https://gotogir.com/v5/api/TimeAttendance/AttendanceHistory"
SHIFT_REQUESTS_URL = "https://gotogir.com/v5/api/ShiftStaff/ShiftRequests"
NEW_REQUEST_URL = "https://gotogir.com/v5/api/ShiftStaff/NewShiftRequest"
REMOVE_REQUEST_URL = "https://gotogir.com/v5/api/ShiftStaff/RemoveShiftRequest"
COLLEAGUES_URL = "https://gotogir.com/v5/api/ShiftStaff/ColleaguesOnShift"

EMPLOYEE_ALIASES = {91335: "Wiktor Przeorek", 2568: "Jakub Tomaszewski", 2300: "Monika Jędryka", 2287: "Sandra Proń"}

_fernet = Fernet(os.environ["GIR_CRED_KEY"].encode())


def encrypt(s: str) -> str:
    return _fernet.encrypt(s.encode()).decode()


def decrypt(s: str) -> str:
    return _fernet.decrypt(s.encode()).decode()


def _jwt_payload(token: str) -> dict:
    try:
        part = token.split(".")[1]
        part += "=" * (-len(part) % 4)
        return json.loads(base64.urlsafe_b64decode(part))
    except Exception:
        return {}


def _cap(s: str) -> str:
    return s[:1].upper() + s[1:].lower() if s else ""


def employee_from_token(token: str, fallback_email: str = "") -> tuple[int | None, str]:
    """Port of extractEmployeeFromToken() from the original api.js."""
    lower = {k.lower(): v for k, v in _jwt_payload(token).items()}
    raw = next((lower[k] for k in ("employeeid", "employee_id", "empid", "idemployee", "sub", "nameid") if lower.get(k) is not None), None)
    try:
        emp_id = int(raw) if raw is not None else None
    except (TypeError, ValueError):
        emp_id = None
    if emp_id in EMPLOYEE_ALIASES:
        return emp_id, EMPLOYEE_ALIASES[emp_id]
    first = lower.get("firstname") or lower.get("first_name") or lower.get("given_name") or ""
    last = lower.get("lastname") or lower.get("last_name") or lower.get("family_name") or lower.get("surname") or ""
    full = next((str(lower[k]) for k in ("fullname", "full_name", "employeename", "employee_name", "displayname", "display_name") if lower.get(k)), "")
    if first or last:
        name = " ".join(p for p in (_cap(str(first)), _cap(str(last))) if p)
    elif full and "@" not in full:
        name = " ".join(_cap(w) for w in full.split())
    elif lower.get("name") and "@" not in str(lower["name"]):
        name = str(lower["name"]).strip()
    elif lower.get("unique_name") and "@" not in str(lower["unique_name"]):
        name = str(lower["unique_name"]).strip()
    else:
        name = fallback_email.split("@")[0] if fallback_email else ""
    if name.lower().replace(" ", "").startswith("wiktorprzeorek"):
        name = "Wiktor Przeorek"
    return emp_id, name

_http_client: httpx.AsyncClient | None = None
_refresh_locks: dict[str, asyncio.Lock] = {}


def _client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None or _http_client.is_closed:
        _http_client = httpx.AsyncClient(
            timeout=25,
            limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
        )
    return _http_client


async def gir_login(email: str, pin: str) -> dict:
    data = {"grant_type": "password", "username": email, "password": pin, "client_id": "mobile",
            "client_secret": "secret", "gir_client": "girstaff"}
    try:
        r = await _client().post(TOKEN_URL, data=data)
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="GIR Staff nie odpowiada. Spróbuj ponownie za chwilę.")
    if r.status_code in (400, 401):
        raise HTTPException(status_code=422, detail="Nieprawidłowy email lub PIN do GIR Staff.")
    if r.status_code >= 400:
        raise HTTPException(status_code=502, detail=f"GIR Staff zwrócił błąd ({r.status_code}).")
    return r.json()


async def save_account(user_id: str, email: str, pin: str, tok: dict) -> dict:
    emp_id, name = employee_from_token(tok["access_token"], email)
    doc = {
        "user_id": user_id, "email": email, "pin_enc": encrypt(pin), "access_token": tok["access_token"],
        "expires_at": time.time() + int(tok.get("expires_in", 3600)) - 60,
        "employee_id": emp_id, "employee_name": name, "connected_at": now_iso(),
    }
    await db.gir_accounts.update_one({"user_id": user_id}, {"$set": doc}, upsert=True)
    return doc


async def get_account(user_id: str) -> dict:
    acc = await db.gir_accounts.find_one({"user_id": user_id}, {"_id": 0})
    if not acc:
        raise HTTPException(status_code=409, detail="Najpierw połącz konto GIR Staff.")
    return acc


async def _refresh(acc: dict) -> dict:
    uid = acc["user_id"]
    lock = _refresh_locks.setdefault(uid, asyncio.Lock())
    async with lock:
        fresh = await db.gir_accounts.find_one({"user_id": uid}, {"_id": 0})
        if fresh and fresh.get("expires_at", 0) > time.time() + 10:
            return fresh
        try:
            pin = decrypt(acc["pin_enc"])
        except InvalidToken:
            raise HTTPException(status_code=409, detail="Zapisany PIN nie jest już ważny — połącz GIR Staff ponownie.")
        try:
            tok = await gir_login(acc["email"], pin)
        except HTTPException as e:
            if e.status_code == 422:
                raise HTTPException(status_code=409, detail="GIR Staff odrzucił zapisany PIN — połącz konto ponownie.")
            raise
        return await save_account(uid, acc["email"], pin, tok)


async def gir_call(user_id: str, method: str, url: str, *, params: dict | None = None, json_body: dict | None = None):
    """Call GIR with the user's token; one transparent re-login on expiry/401."""
    acc = await get_account(user_id)
    if acc.get("expires_at", 0) < time.time():
        acc = await _refresh(acc)
    for attempt in (1, 2):
        try:
            r = await _client().request(method, url, params=params, json=json_body,
                                        headers={"Authorization": f"Bearer {acc['access_token']}"})
        except httpx.HTTPError:
            raise HTTPException(status_code=502, detail="GIR Staff nie odpowiada. Spróbuj ponownie za chwilę.")
        if r.status_code == 401 and attempt == 1:
            acc = await _refresh(acc)
            continue
        if r.status_code >= 400:
            logger.warning("GIR %s %s -> %s %s", method, url, r.status_code, r.text[:200])
            raise HTTPException(status_code=502, detail=f"GIR Staff zwrócił błąd ({r.status_code}).")
        if not r.content:
            return None
        try:
            return r.json()
        except ValueError:
            return None
    return None
