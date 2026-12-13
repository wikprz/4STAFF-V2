"""Server-side port of detectScheduleChanges(): compare the new GIR schedule with the last synced snapshot."""

from pymongo import UpdateOne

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


def _day_key(item: dict) -> str:
    for field in ("BusinessDate", "businessDate", "Date", "date", "StartDate", "startDate"):
        val = item.get(field)
        if val and len(str(val)) >= 10:
            return str(val)[:10]
    return ""


def _att_key(rec: dict) -> str:
    day = _day_key(rec)
    start = str(rec.get("StartDate") or rec.get("startDate") or rec.get("EntryTime") or "")
    end = str(rec.get("EndDate") or rec.get("endDate") or rec.get("ExitTime") or "")
    rid = str(rec.get("Id") or rec.get("id") or "")
    return f"{day}|{start}|{end}|{rid}"


async def archive_and_merge_history(
    user_id: str,
    shift_days: list[dict],
    attendance: list[dict],
) -> tuple[list[dict], list[dict]]:
    """Zapisuje nowe/świeże rekordy paczką (bulk_write) i scala z pełną historią z MongoDB."""
    now = now_iso()

    day_ops: list[UpdateOne] = []
    for d in shift_days or []:
        if not isinstance(d, dict):
            continue
        k = _day_key(d)
        if not k:
            continue
        day_ops.append(
            UpdateOne(
                {"user_id": user_id, "date": k},
                {"$set": {"user_id": user_id, "date": k, "data": d, "updated_at": now}},
                upsert=True,
            )
        )
    if day_ops:
        await db.shift_history_days.bulk_write(day_ops, ordered=False)

    att_ops: list[UpdateOne] = []
    for rec in attendance or []:
        if not isinstance(rec, dict):
            continue
        ak = _att_key(rec)
        k = _day_key(rec)
        if not ak or not k:
            continue
        att_ops.append(
            UpdateOne(
                {"user_id": user_id, "att_key": ak},
                {"$set": {"user_id": user_id, "att_key": ak, "date": k, "data": rec, "updated_at": now}},
                upsert=True,
            )
        )
    if att_ops:
        await db.shift_history_attendance.bulk_write(att_ops, ordered=False)

    stored_days = await db.shift_history_days.find(
        {"user_id": user_id}, {"_id": 0, "date": 1, "data": 1}
    ).to_list(4000)
    merged_days_by_date: dict[str, dict] = {}
    for row in stored_days:
        if row.get("date") and isinstance(row.get("data"), dict):
            merged_days_by_date[row["date"]] = row["data"]
    for d in shift_days or []:
        if isinstance(d, dict) and _day_key(d):
            merged_days_by_date[_day_key(d)] = d

    stored_att = await db.shift_history_attendance.find(
        {"user_id": user_id}, {"_id": 0, "att_key": 1, "data": 1}
    ).to_list(15000)
    merged_att_by_key: dict[str, dict] = {}
    for row in stored_att:
        if row.get("att_key") and isinstance(row.get("data"), dict):
            merged_att_by_key[row["att_key"]] = row["data"]
    for rec in attendance or []:
        if isinstance(rec, dict) and _att_key(rec):
            merged_att_by_key[_att_key(rec)] = rec

    all_days = [merged_days_by_date[k] for k in sorted(merged_days_by_date)]
    all_att = [merged_att_by_key[k] for k in sorted(merged_att_by_key)]
    return all_days, all_att