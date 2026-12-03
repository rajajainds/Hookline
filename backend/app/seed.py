import asyncio
from typing import Any

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import AsyncSessionLocal, engine
from app.models import Setting, Vibe

BUILTIN_VIBES: list[tuple[str, str]] = [
    ("Party", "party"),
    ("Love", "love"),
    ("Sad", "sad"),
    ("Workout", "workout"),
    ("Chill", "chill"),
]

DEFAULT_SETTINGS: dict[str, Any] = {
    "crossfade_sec": 6,
    "volume": 90,
    "display_name": "Local DJ",
}


async def seed_all(session: AsyncSession) -> None:
    """Idempotently seed the 5 built-in vibes and default settings."""
    vibe_rows = [
        {"name": name, "slug": slug, "is_builtin": True, "theme": None}
        for name, slug in BUILTIN_VIBES
    ]
    await session.execute(
        pg_insert(Vibe).values(vibe_rows).on_conflict_do_nothing(index_elements=["slug"])
    )

    setting_rows = [{"key": key, "value": value} for key, value in DEFAULT_SETTINGS.items()]
    await session.execute(
        pg_insert(Setting).values(setting_rows).on_conflict_do_nothing(index_elements=["key"])
    )
    await session.commit()


async def _run_cli() -> None:
    async with AsyncSessionLocal() as session:
        await seed_all(session)
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(_run_cli())
