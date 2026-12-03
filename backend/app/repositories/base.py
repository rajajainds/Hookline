import uuid
from typing import Generic, TypeVar

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import Base

ModelT = TypeVar("ModelT", bound=Base)


class BaseRepository(Generic[ModelT]):
    """Shared async SQLAlchemy CRUD helpers for repositories."""

    def __init__(self, session: AsyncSession, model: type[ModelT]) -> None:
        self.session = session
        self.model = model

    async def get_by_id(self, entity_id: uuid.UUID | str) -> ModelT | None:
        """Fetch a single entity by primary key or return None."""
        return await self.session.get(self.model, entity_id)

    async def list_all(self, limit: int = 100, offset: int = 0) -> list[ModelT]:
        """List entities with pagination bounds."""
        stmt = select(self.model).limit(limit).offset(offset)
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    def add(self, instance: ModelT) -> ModelT:
        """Stage a new entity on the current session."""
        self.session.add(instance)
        return instance

    async def delete(self, instance: ModelT) -> None:
        """Mark an entity for deletion in the current session."""
        await self.session.delete(instance)

    async def flush(self) -> None:
        """Flush pending SQL statements without committing the transaction."""
        await self.session.flush()
