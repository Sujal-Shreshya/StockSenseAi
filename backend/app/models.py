from datetime import datetime, timezone

from sqlalchemy import JSON, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .config import START_BALANCE
from .db import Base


def now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def user_fk():
    return mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(200), unique=True)
    password_hash: Mapped[str]
    role: Mapped[str] = mapped_column(default="user")  # user | superadmin
    status: Mapped[str] = mapped_column(default="pending")  # pending | active | revoked
    token_version: Mapped[int] = mapped_column(default=0)
    balance: Mapped[float] = mapped_column(default=START_BALANCE)
    daily_loss_limit: Mapped[float] = mapped_column(default=0)  # 0 = off
    halted: Mapped[str] = mapped_column(default="")  # "" | "kill" | "daily:YYYY-MM-DD"
    day: Mapped[str] = mapped_column(default="")
    day_start_equity: Mapped[float] = mapped_column(default=START_BALANCE)
    created_at: Mapped[datetime] = mapped_column(default=now)


class Order(Base):
    __tablename__ = "orders"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = user_fk()
    book: Mapped[str] = mapped_column(default="manual")  # manual | dep:<id>
    symbol: Mapped[str]
    side: Mapped[str]  # buy | sell
    type: Mapped[str]  # market | limit | stop_loss | take_profit
    size: Mapped[int]
    price: Mapped[float | None] = mapped_column(default=None)  # limit or trigger price
    reduce_only: Mapped[bool] = mapped_column(default=False)
    leverage: Mapped[int] = mapped_column(default=10)
    group: Mapped[str] = mapped_column(default="")  # one-cancels-other bracket id
    status: Mapped[str] = mapped_column(default="open")  # open | filled | cancelled | rejected
    fill_price: Mapped[float | None] = mapped_column(default=None)
    note: Mapped[str] = mapped_column(default="")
    created_at: Mapped[datetime] = mapped_column(default=now)


class Fill(Base):
    __tablename__ = "fills"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = user_fk()
    book: Mapped[str]
    symbol: Mapped[str]
    side: Mapped[str]
    size: Mapped[int]
    price: Mapped[float]
    fee: Mapped[float]
    realised: Mapped[float] = mapped_column(default=0)
    created_at: Mapped[datetime] = mapped_column(default=now)


class Position(Base):
    __tablename__ = "positions"
    __table_args__ = (UniqueConstraint("user_id", "book", "symbol"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = user_fk()
    book: Mapped[str]
    symbol: Mapped[str]
    size: Mapped[int] = mapped_column(default=0)  # + long, - short
    entry: Mapped[float] = mapped_column(default=0)
    leverage: Mapped[int] = mapped_column(default=10)


class Deployment(Base):
    __tablename__ = "deployments"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = user_fk()
    strategy: Mapped[str]
    params: Mapped[dict] = mapped_column(JSON, default=dict)
    state: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(default="running")  # running | paused | stopped
    created_at: Mapped[datetime] = mapped_column(default=now)


class Event(Base):
    __tablename__ = "events"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = user_fk()
    book: Mapped[str] = mapped_column(default="")
    message: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(default=now)


class Equity(Base):
    __tablename__ = "equity"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = user_fk()
    value: Mapped[float]
    created_at: Mapped[datetime] = mapped_column(default=now)
