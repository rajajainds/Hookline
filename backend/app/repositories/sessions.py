import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import PlayEvent, PlaySession
from app.repositories.base import BaseRepository


class SessionRepository(BaseRepository[PlaySession]):
    """Data access helpers for live playback sessions and play events."""

    def __init__(self, session: AsyncSession) -> None:
        super().__init__(session, PlaySession)

    async def get_with_events(self, session_id: uuid.UUID) -> PlaySession | None:
        """Fetch a play session with chronologically ordered events."""
        stmt = (
            select(PlaySession)
            .where(PlaySession.id == session_id)
            .options(selectinload(PlaySession.events))
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    def add_event(self, event: PlayEvent) -> PlayEvent:
        """Stage a new PlayEvent row."""
        self.session.add(event)
        return event
