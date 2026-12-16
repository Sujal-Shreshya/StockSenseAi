from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse

from . import config, engine
from .api import router
from .broker import BrokerError
from .db import init_db
from .market import MarketError


@asynccontextmanager
async def lifespan(_: FastAPI):
    await init_db()
    task = await engine.start() if config.RUN_JOBS else None
    yield
    if task:
        await engine.stop(task)


app = FastAPI(title="SmartAlgo", lifespan=lifespan)
app.include_router(router)


@app.exception_handler(BrokerError)
async def broker_error(_: Request, exc: BrokerError):
    return JSONResponse({"detail": str(exc)}, status_code=400)


@app.exception_handler(MarketError)
async def market_error(_: Request, exc: MarketError):
    return JSONResponse({"detail": str(exc)}, status_code=502)


# Serve the built frontend (frontend/dist) so one command runs the whole app.
DIST = config.ROOT.parent / "frontend" / "dist"


@app.get("/{path:path}", include_in_schema=False)
async def frontend(path: str):
    if path.startswith("api/") or not DIST.exists():
        return JSONResponse({"detail": "Not found"}, status_code=404)
    file = (DIST / path).resolve()
    if file.is_file() and file.is_relative_to(DIST.resolve()):
        return FileResponse(file)
    return FileResponse(DIST / "index.html")
