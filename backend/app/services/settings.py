from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories.settings import SettingsRepository
from app.schemas.catalog import SettingsPayload
from app.seed import DEFAULT_SETTINGS


class SettingsService:
    """Read and persist application settings."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = SettingsRepository(session)

    async def get_settings(self) -> SettingsPayload:
        """Return current settings merged over built-in defaults."""
        stored = await self.repo.get_all_map()
        return SettingsPayload(
            crossfade_sec=int(stored.get("crossfade_sec", DEFAULT_SETTINGS["crossfade_sec"])),
            volume=int(stored.get("volume", DEFAULT_SETTINGS["volume"])),
            display_name=str(stored.get("display_name", DEFAULT_SETTINGS["display_name"])),
        )

    async def update_settings(self, payload: SettingsPayload) -> SettingsPayload:
        """Persist validated settings and return the saved values."""
        await self.repo.upsert_many(
            {
                "crossfade_sec": payload.crossfade_sec,
                "volume": payload.volume,
                "display_name": payload.display_name,
            }
        )
        await self.session.commit()
        return payload
