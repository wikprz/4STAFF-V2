import asyncio
from contextlib import asynccontextmanager, suppress
from fastapi import FastAPI, APIRouter, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from dotenv import load_dotenv
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
from lib.db import client, ensure_indexes
from lib.context import current_request_id, new_request_id, request_id_var
from lib.firebase_import import run_import
try:  # launched as `backend.server` (the default)
    from backend.clerk_auth import clerk_router, require_user  # noqa: F401
except ModuleNotFoundError:  # launched from inside backend/ as `server`
    from clerk_auth import clerk_router, require_user  # noqa: F401

from routers import admin, gir, live, notes, push, social

APP_VERSION = "2.0.0"

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.index_task = asyncio.create_task(ensure_indexes())  # background: a big index build must not block boot

    async def _firebase_import():
        try:
            await run_import()
        except Exception:
            logger.exception("firebase import failed (will retry on next start)")
    app.state.fb_task = asyncio.create_task(_firebase_import())
    yield
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()


app = FastAPI(lifespan=lifespan, title="4STAFF API", version=APP_VERSION)


@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    """Every response carries X-Request-ID so any failed write can be traced in logs + audit."""
    rid = request.headers.get("x-request-id") or new_request_id()
    token = request_id_var.set(rid)
    try:
        response = await call_next(request)
    except Exception:
        logger.exception("unhandled error request_id=%s path=%s", rid, request.url.path)
        response = JSONResponse(status_code=500, content={"detail": "Wewnętrzny błąd serwera", "request_id": rid})
    finally:
        request_id_var.reset(token)
    response.headers["X-Request-ID"] = rid
    return response


@app.exception_handler(StarletteHTTPException)
async def http_error(request: Request, exc: StarletteHTTPException):
    return JSONResponse(status_code=exc.status_code, headers=getattr(exc, "headers", None),
                        content={"detail": exc.detail, "request_id": current_request_id()})


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    errors = [{"field": ".".join(str(p) for p in e["loc"] if p != "body"), "message": e["msg"]} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"detail": "Nieprawidłowe dane formularza", "errors": errors,
                                                  "request_id": current_request_id()})


api_router = APIRouter(prefix="/api")


@api_router.get("/")
async def root():
    return {"message": "4STAFF API", "version": APP_VERSION}


@api_router.get("/version")
async def version():
    return {"version": APP_VERSION}


api_router.include_router(gir.router)
api_router.include_router(social.router)
api_router.include_router(notes.router)
api_router.include_router(push.router)
api_router.include_router(live.router)
api_router.include_router(admin.router)
api_router.include_router(admin.changelog_router)
api_router.include_router(admin.notifications_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID"],
)

app.include_router(clerk_router)  # /api/clerk/config and /api/__clerk/*
# Include the router in the main app
app.include_router(api_router)
