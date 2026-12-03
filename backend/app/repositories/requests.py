from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SongRequest
from app.models.enums import RequestStatus
from app.repositories.base import BaseRepository


class RequestRepository(BaseRepository[SongRequest]):
    """Data access helpers for missing song requests."""

    def __init__(self, session: AsyncSession) -> None:
        super().__init__(session, SongRequest)

    async def list_by_status(self, status_filter: RequestStatus | None = None) -> list[SongRequest]:
        """List song requests ordered newest first."""
        stmt = select(SongRequest)
        if status_filter is not None:
            stmt = stmt.where(SongRequest.status == status_filter)
        stmt = stmt.order_by(SongRequest.created_at.desc())
        return list((await self.session.execute(stmt)).scalars().all())
