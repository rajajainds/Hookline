from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Setting


class SettingsRepository:
    """Data access helpers for key-value settings."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_all_map(self) -> dict[str, Any]:
        """Return all stored settings keyed by name."""
        rows = (await self.session.execute(select(Setting))).scalars().all()
        return {row.key: row.value for row in rows}

    async def upsert_many(self, values: dict[str, Any]) -> None:
        """Insert or update settings keys atomically."""
        for key, value in values.items():
            stmt = (
                pg_insert(Setting)
                .values(key=key, value=value)
                .on_conflict_do_update(
                    index_elements=["key"],
                    set_={"value": value},
                )
            )
            await self.session.execute(stmt)
