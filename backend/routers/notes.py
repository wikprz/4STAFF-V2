import re

from fastapi import APIRouter, Depends, HTTPException, Query

from lib.auth import current_member
from lib.context import now_iso
from lib.db import db
from models.staff import ShiftNote, ShiftNoteIn
from routers.social import sync_shared_notes

router = APIRouter(prefix="/notes")
DATE_RE = r"^\d{4}-\d{2}-\d{2}$"


def _bingo(nums: list[int]) -> list[int]:
    """Original normalizeBingoNumbers(): 1–49 only, FREE SPACE (25) always marked."""
    return sorted({25, *[n for n in nums if 1 <= n <= 49]})


@router.get("", response_model=list[ShiftNote])
async def list_notes(month: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}$"), member: dict = Depends(current_member)):
    q: dict = {"user_id": member["user_id"]}
    if month:
        q["date"] = {"$regex": f"^{month}"}
    return [ShiftNote(**d) for d in await db.shift_notes.find(q, {"_id": 0, "user_id": 0}).sort("date", -1).to_list(1000)]


@router.put("/{day}", response_model=ShiftNote)
async def save_note(day: str, body: ShiftNoteIn, member: dict = Depends(current_member)):
    if not re.match(DATE_RE, day):
        raise HTTPException(status_code=422, detail="Nieprawidłowa data")
    tags = [t.strip()[:30] for t in body.tags if t.strip()]
    doc = {"date": day, "mood": body.mood, "text": body.text.strip(), "tags": list(dict.fromkeys(tags)),
           "bingo": _bingo(body.bingo), "updated_at": now_iso()}
    await db.shift_notes.update_one({"user_id": member["user_id"], "date": day}, {"$set": doc}, upsert=True)
    await sync_shared_notes(member["user_id"])
    return ShiftNote(**doc)


@router.delete("/{day}")
async def delete_note(day: str, member: dict = Depends(current_member)):
    res = await db.shift_notes.delete_one({"user_id": member["user_id"], "date": day})
    if not res.deleted_count:
        raise HTTPException(status_code=404, detail="Brak notatki dla tego dnia")
    await sync_shared_notes(member["user_id"])
    return {"date": day, "deleted": True}