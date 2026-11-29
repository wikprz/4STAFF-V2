"""Preview-only helper: ensure Clerk test users (admin/manager/worker) exist, set their roles in
the app DB, and write short-lived session tokens + sign-in tickets to /tmp/4staff_tokens.json.
Run: cd /app/backend && python seed_test_users.py   (never prints the secret key)"""

import asyncio
import json
import os
import urllib.parse
import urllib.request

from lib.context import now_iso
from lib.db import db

SK = os.environ["CLERK_SECRET_KEY"]
PASSWORD = "Test-pass-4staff-2026!"
USERS = [
    ("admin", "admin+clerk_test@4staff.dev", "Piotr", "Admin"),
    ("manager", "manager+clerk_test@4staff.dev", "Anna", "Manager"),
    ("worker", "worker+clerk_test@4staff.dev", "Jan", "Worker"),
]


def bapi(method: str, path: str, body: dict | None = None):
    req = urllib.request.Request(
        "https://api.clerk.com/v1" + path,
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
        headers={"Authorization": "Bearer " + SK, "Content-Type": "application/json", "User-Agent": "emergent-test"},
    )
    return json.load(urllib.request.urlopen(req))


def ensure_user(email: str, first: str, last: str) -> str:
    found = bapi("GET", "/users?" + urllib.parse.urlencode({"email_address": email}))
    if found:
        return found[0]["id"]
    return bapi("POST", "/users", {"email_address": [email], "password": PASSWORD, "first_name": first,
                                   "last_name": last, "skip_password_checks": True})["id"]


async def main():
    out = {}
    for role, email, first, last in USERS:
        uid = ensure_user(email, first, last)
        await db.users.update_one(
            {"user_id": uid},
            {"$set": {"env": "preview", "email": email, "name": f"{first} {last}"},
             "$setOnInsert": {"department": "", "phone": "", "created_at": now_iso()}},
            upsert=True,
        )
        session = bapi("POST", "/sessions", {"user_id": uid})
        token = bapi("POST", f"/sessions/{session['id']}/tokens", {"expires_in_seconds": 3600})["jwt"]
        ticket = bapi("POST", "/sign_in_tokens", {"user_id": uid, "expires_in_seconds": 3600})["token"]
        out[role] = {"user_id": uid, "email": email, "token": token, "ticket": ticket}
    with open("/tmp/4staff_tokens.json", "w") as f:
        json.dump(out, f)
    print("ok:", {r: v["user_id"] for r, v in out.items()})


if __name__ == "__main__":
    asyncio.run(main())
