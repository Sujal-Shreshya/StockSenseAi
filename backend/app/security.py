import time

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from . import config
from .db import get_db
from .models import User

COOKIE = "session"
_hits: dict[str, list[float]] = {}


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode()[:72], bcrypt.gensalt()).decode()


def check_password(password: str, hashed: str) -> bool:
    return bcrypt.checkpw(password.encode()[:72], hashed.encode())


def make_token(user: User) -> str:
    payload = {"sub": str(user.id), "v": user.token_version, "exp": int(time.time()) + 7 * 86400}
    return jwt.encode(payload, config.SECRET_KEY, algorithm="HS256")


def rate_limit(key: str, limit: int = 10, window: int = 60) -> None:
    cutoff = time.time() - window
    recent = [t for t in _hits.get(key, []) if t > cutoff]
    if len(recent) >= limit:
        raise HTTPException(429, "Too many attempts. Wait a minute and try again.")
    _hits[key] = recent + [time.time()]


async def current_user(request: Request, db: AsyncSession = Depends(get_db)) -> User:
    try:
        data = jwt.decode(request.cookies.get(COOKIE, ""), config.SECRET_KEY, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Please log in.")
    user = await db.get(User, int(data["sub"]))
    if not user or user.status != "active" or user.token_version != data["v"]:
        raise HTTPException(401, "Please log in.")
    return user


async def superadmin(user: User = Depends(current_user)) -> User:
    if user.role != "superadmin":
        raise HTTPException(403, "Only the SuperAdmin can do this.")
    return user
