import uuid

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import Set, SetItem
from app.repositories.base import BaseRepository


class SetRepository(BaseRepository[Set]):
    """Data access helpers for saved sets and their ordered items."""

    def __init__(self, session: AsyncSession) -> None:
        super().__init__(session, Set)

    async def get_with_items(
        self,
        set_id: uuid.UUID,
        user_id: uuid.UUID | None = None,
    ) -> Set | None:
        """Fetch a saved set with ordered SetItem rows, optionally scoped to an owner."""
        stmt = select(Set).where(Set.id == set_id).options(selectinload(Set.items))
        if user_id is not None:
            stmt = stmt.where(Set.user_id == user_id)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_with_counts(self, user_id: uuid.UUID | None = None) -> list[tuple[Set, int]]:
        """List saved sets ordered newest first with item counts, optionally scoped by owner."""
        stmt = (
            select(Set, func.count(SetItem.song_id))
            .outerjoin(SetItem, SetItem.set_id == Set.id)
            .group_by(Set.id)
            .order_by(Set.created_at.desc())
        )
        if user_id is not None:
            stmt = stmt.where(Set.user_id == user_id)
        rows = (await self.session.execute(stmt)).all()
        return [(set_obj, int(count)) for set_obj, count in rows]

    async def list_all_with_items(self) -> list[Set]:
        """Fetch all saved sets with items for export."""
        stmt = select(Set).options(selectinload(Set.items)).order_by(Set.created_at.asc())
        return list((await self.session.execute(stmt)).scalars().all())

    async def replace_items(self, set_id: uuid.UUID, song_ids: list[uuid.UUID]) -> None:
        """Replace ordered song items for a set."""
        await self.session.execute(delete(SetItem).where(SetItem.set_id == set_id))
        for position, song_id in enumerate(song_ids):
            self.session.add(SetItem(set_id=set_id, position=position, song_id=song_id))
