import os
import secrets
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _secret() -> str:
    """Use SECRET_KEY if set, otherwise create one once and keep it in .secret_key."""
    if os.getenv("SECRET_KEY"):
        return os.environ["SECRET_KEY"]
    path = ROOT / ".secret_key"
    if not path.exists():
        path.write_text(secrets.token_hex(32))
        path.chmod(0o600)
    return path.read_text().strip()


DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite+aiosqlite:///{ROOT / 'smartalgo.db'}")
MARKET_DATA = os.getenv("MARKET_DATA", "delta")  # "delta" or "demo"
DELTA_URL = os.getenv("DELTA_URL", "https://api.india.delta.exchange")
SECRET_KEY = _secret()
RUN_JOBS = os.getenv("RUN_BACKGROUND_JOBS", "true") == "true"
START_BALANCE = 10_000.0
