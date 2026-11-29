"""The signed-in 4STAFF account (Clerk). No roles: every account sees only its own GIR data."""

import os

import requests
from fastapi import Depends
from pymongo import ReturnDocument
from starlette.concurrency import run_in_threadpool

from clerk_auth import require_user
from lib.context import now_iso
from lib.db import db

ENV = "live" if os.environ.get("CLERK_PUBLISHABLE_KEY", "").startswith("pk_live_") else "preview"


def _clerk_profile(user_id: str) -> dict:
    """One Clerk lookup on first sign-in (never per request)."""
    r = requests.get(
        f"https://api.clerk.com/v1/users/{user_id}",
        timeout=10,
        headers={"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}", "User-Agent": "emergent-app"},
    )
    r.raise_for_status()
    data = r.json()
    emails = data.get("email_addresses") or []
    primary = next((e for e in emails if e.get("id") == data.get("primary_email_address_id")), emails[0] if emails else None)
    email = (primary or {}).get("email_address", "")
    name = " ".join(p for p in [data.get("first_name"), data.get("last_name")] if p).strip()
    return {"email": email, "name": name or (email.split("@")[0] if email else "Użytkownik")}


async def current_member(user: dict = Depends(require_user)) -> dict:
    uid = user["user_id"]
    member = await db.users.find_one({"user_id": uid}, {"_id": 0})
    if member is None or not member.get("email"):
        first_time = member is None
        profile = await run_in_threadpool(_clerk_profile, uid)
        member = await db.users.find_one_and_update(
            {"user_id": uid},
            {"$set": {"email": profile["email"]},
             "$setOnInsert": {"user_id": uid, "name": profile["name"], "created_at": now_iso()}},
            upsert=True, projection={"_id": 0}, return_document=ReturnDocument.AFTER,
        )
        if first_time:  # old 4Staff (Firebase) data registered under the same verified email
            from lib.firebase_import import claim
            await claim(member)
    if member.get("env") != ENV:
        await db.users.update_one({"user_id": uid}, {"$set": {"env": ENV}})
    return {**member, "env": ENV}
