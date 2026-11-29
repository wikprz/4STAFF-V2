import hmac
import os
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request
from pymongo.errors import DuplicateKeyError

from lib.auth import current_member
from lib.context import now_iso
from lib.db import db
from lib.webpush import run_tick, send_to_user, vapid
from models.staff import PushConfig, PushSubscriptionIn, PushTestOut, PushUnsubscribeIn

router = APIRouter()


@router.get("/push/config", response_model=PushConfig)
async def push_config(member: dict = Depends(current_member)):
    _, public_key = await vapid()
    return PushConfig(public_key=public_key, devices=await db.push_subscriptions.count_documents({"user_id": member["user_id"]}))


@router.post("/push/subscribe", response_model=PushConfig)
async def subscribe(body: PushSubscriptionIn, member: dict = Depends(current_member)):
    """One record per browser endpoint; re-subscribing on another 4Staff account moves the device over."""
    await db.push_subscriptions.update_one({"endpoint": body.endpoint}, {"$set": {
        "user_id": member["user_id"], "endpoint": body.endpoint, "keys": body.keys.model_dump(), "updated_at": now_iso()}}, upsert=True)
    return await push_config(member)


@router.post("/push/unsubscribe", response_model=PushConfig)
async def unsubscribe(body: PushUnsubscribeIn, member: dict = Depends(current_member)):
    await db.push_subscriptions.delete_one({"endpoint": body.endpoint, "user_id": member["user_id"]})
    return await push_config(member)


@router.post("/push/test", response_model=PushTestOut)
async def push_test(member: dict = Depends(current_member)):
    if not await db.push_subscriptions.count_documents({"user_id": member["user_id"]}):
        raise HTTPException(status_code=409, detail="Najpierw włącz powiadomienia przy zamkniętej aplikacji na tym urządzeniu.")
    sent = await send_to_user(member["user_id"], "4Staff", "Powiadomienia przy zamkniętej aplikacji działają ✅", "4staff-test")
    return PushTestOut(sent=sent)


@router.post("/cron/push-tick", status_code=202)
async def cron_push_tick(request: Request, background: BackgroundTasks, authorization: str = Header(default=""),
                         x_webhook_id: str = Header(default="")):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "")
    token = authorization[7:] if authorization.startswith("Bearer ") else ""
    if not secret or not token or not hmac.compare_digest(token.encode(), secret.encode()):
        raise HTTPException(status_code=401, detail="Unauthorized")
    run_id = x_webhook_id
    if not run_id:
        try:
            run_id = str((await request.json() or {}).get("run_id") or "")
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid webhook body")
    if run_id:
        try:
            await db.cron_runs.insert_one({"run_id": run_id, "name": "push-tick", "created_at": datetime.now(timezone.utc)})
        except DuplicateKeyError:
            return {"accepted": True, "duplicate": True}
    background.add_task(run_tick)
    return {"accepted": True, "duplicate": False}
