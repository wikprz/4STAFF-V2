"""Server-side port of detectScheduleChanges(): compare the new GIR schedule with the last synced snapshot."""

from lib.context import now_iso
from lib.dates import today_iso
from lib.db import db


def snapshot(shift_days: list) -> dict[str, dict]:
    snap: dict[str, dict] = {}
    for day in shift_days or []:
        key = str(day.get("BusinessDate", ""))[:10]
        shifts = sorted(day.get("Shifts") or [], key=lambda s: str(s.get("StartDate", "")))
        if not key or not shifts:
            continue
        snap[key] = {
            "range": ", ".join(f"{str(s.get('StartDate', ''))[11:16]}–{str(s.get('EndDate', ''))[11:16]}" for s in shifts),
            "job": ", ".join(dict.fromkeys(s.get("JobAbbr") or s.get("JobDescription") or "" for s in shifts if s.get("JobAbbr") or s.get("JobDescription"))),
        }
    return snap


def diff(old: dict, new: dict, today: str) -> list[dict]:
    out = []
    for k in sorted(set(old) | set(new)):
        if k < today:
            continue
        prev, curr = old.get(k), new.get(k)
        if not prev and curr:
            out.append({"type": "added", "date": k, "text": f"Dodano zmianę: {curr['range']}" + (f" ({curr['job']})" if curr["job"] else "")})
        elif prev and not curr:
            out.append({"type": "removed", "date": k, "text": f"Usunięto zmianę (było {prev['range']})"})
        elif prev and curr and prev["range"] != curr["range"]:
            out.append({"type": "changed", "date": k, "text": f"Zmiana godzin: {prev['range']} → {curr['range']}"})
    return out


async def detect(user_id: str, shift_days: list) -> tuple[list[dict], str]:
    """Store the new snapshot; accumulate new diffs into the user's pending (undismissed) list."""
    new = snapshot(shift_days)
    prev = await db.schedule_snapshots.find_one({"user_id": user_id}, {"_id": 0})
    today = today_iso()
    upcoming = [{"id": s.get("Id"), "start": str(s.get("StartDate", "")), "end": str(s.get("EndDate", "")),
                 "job": s.get("JobAbbr") or s.get("JobDescription") or ""}
                for day in shift_days or [] for s in day.get("Shifts") or [] if str(s.get("StartDate", ""))[:10] >= today]
    await db.schedule_snapshots.update_one({"user_id": user_id}, {"$set": {"snap": new, "shifts": upcoming, "updated_at": now_iso()}}, upsert=True)
    pending = await db.schedule_diffs.find_one({"user_id": user_id}, {"_id": 0}) or {"diffs": [], "detected_at": ""}
    if prev is not None:
        found = diff(prev.get("snap") or {}, new, today_iso())
        if found:
            merged = {d["date"]: d for d in pending["diffs"]}
            merged.update({d["date"]: d for d in found})
            pending = {"diffs": [merged[k] for k in sorted(merged)], "detected_at": now_iso()}
            await db.schedule_diffs.update_one({"user_id": user_id}, {"$set": pending}, upsert=True)
    return [d for d in pending["diffs"] if d["date"] >= today], pending["detected_at"]
