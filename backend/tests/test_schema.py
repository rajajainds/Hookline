from decimal import Decimal
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import Song, Vibe
from app.seed import seed_all

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _make_alembic_config(db_url: str) -> Config:
    """Build an Alembic Config pointing at the requested database URL."""
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)
    return cfg


@pytest.fixture(scope="module")
def migrated_test_db() -> None:
    """Ensure the test database has the schema applied for schema constraint tests."""
    cfg = _make_alembic_config(settings.test_database_url)
    command.upgrade(cfg, "head")


def test_migration_upgrade_and_downgrade() -> None:
    """Alembic upgrade head -> downgrade base -> upgrade head runs cleanly."""
    cfg = _make_alembic_config(settings.test_database_url)
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")


@pytest.mark.asyncio
async def test_hook_order_constraint_rejected(
    migrated_test_db: None,
    db_session: AsyncSession,
) -> None:
    """Check constraint rejects hook_end_sec < hook_start_sec + 5."""
    song = Song(
        youtube_id="dQw4w9WgXcQ",
        title="Test Song",
        language="English",
        duration_sec=200,
        hook_start_sec=Decimal("20.00"),
        hook_end_sec=Decimal("24.00"),
        energy=2,
    )
    db_session.add(song)
    with pytest.raises(IntegrityError):
        await db_session.commit()
    await db_session.rollback()


@pytest.mark.asyncio
async def test_energy_range_constraint_rejected(
    migrated_test_db: None,
    db_session: AsyncSession,
) -> None:
    """Check constraint rejects energy outside 1..3."""
    song = Song(
        youtube_id="abc12345678",
        title="Bad Energy",
        language="Hindi",
        duration_sec=180,
        hook_start_sec=Decimal("10.00"),
        hook_end_sec=Decimal("30.00"),
        energy=4,
    )
    db_session.add(song)
    with pytest.raises(IntegrityError):
        await db_session.commit()
    await db_session.rollback()


@pytest.mark.asyncio
async def test_unique_youtube_id_enforced(
    migrated_test_db: None,
    db_session: AsyncSession,
) -> None:
    """Unique constraint on songs.youtube_id rejects duplicates."""
    await db_session.execute(text("DELETE FROM songs WHERE youtube_id = 'uniq1234567'"))
    await db_session.commit()

    first = Song(
        youtube_id="uniq1234567",
        title="First",
        language="Hindi",
        duration_sec=180,
        hook_start_sec=Decimal("10.00"),
        hook_end_sec=Decimal("40.00"),
        energy=2,
    )
    db_session.add(first)
    await db_session.commit()

    duplicate = Song(
        youtube_id="uniq1234567",
        title="Second",
        language="Hindi",
        duration_sec=180,
        hook_start_sec=Decimal("10.00"),
        hook_end_sec=Decimal("40.00"),
        energy=2,
    )
    db_session.add(duplicate)
    with pytest.raises(IntegrityError):
        await db_session.commit()
    await db_session.rollback()

    await db_session.execute(text("DELETE FROM songs WHERE youtube_id = 'uniq1234567'"))
    await db_session.commit()


@pytest.mark.asyncio
async def test_seed_is_idempotent_and_creates_five_builtin_vibes(
    migrated_test_db: None,
    db_session: AsyncSession,
) -> None:
    """Running seed_all twice leaves exactly the 5 built-in vibes."""
    await seed_all(db_session)
    await seed_all(db_session)

    result = await db_session.execute(select(Vibe).where(Vibe.is_builtin.is_(True)))
    vibes = result.scalars().all()
    assert len(vibes) == 5
    assert {v.name for v in vibes} == {"Party", "Love", "Sad", "Workout", "Chill"}
