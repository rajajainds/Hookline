from pathlib import Path

import pytest
import pytest_asyncio
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.seed import seed_all

BACKEND_DIR = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module", autouse=True)
def _ensure_schema() -> None:
    """Apply Alembic migrations once per API test module."""
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", settings.test_database_url)
    command.upgrade(cfg, "head")


@pytest_asyncio.fixture(autouse=True)
async def _clean_database(db_session: AsyncSession) -> None:
    """Reset mutable rows and ensure built-in vibes are seeded before each API test."""
    await db_session.execute(
        text(
            "TRUNCATE TABLE play_events, play_sessions, set_items, sets, users, "
            "hook_votes, song_vibes, song_artists, songs, artists, song_requests, settings "
            "RESTART IDENTITY CASCADE"
        )
    )
    await db_session.execute(text("DELETE FROM vibes WHERE is_builtin = false"))
    await db_session.commit()
    await seed_all(db_session)
