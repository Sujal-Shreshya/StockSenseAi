import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.update(DATABASE_URL="sqlite+aiosqlite://", MARKET_DATA="demo",
                  RUN_BACKGROUND_JOBS="false", SECRET_KEY="test-" * 8)

import asyncio

import pytest
from fastapi.testclient import TestClient

from app import security
from app.db import Base, engine
from app.main import app
from app.market import market


@pytest.fixture
def client():
    security._hits.clear()
    market.clock = lambda: 1_800_000_000.0  # frozen prices

    async def reset():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)

    asyncio.run(reset())
    with TestClient(app) as c:
        yield c


@pytest.fixture
def admin(client):
    body = {"email": "admin@example.com", "password": "password123"}
    client.post("/api/auth/register", json=body)
    client.post("/api/auth/login", json=body)
    return client
