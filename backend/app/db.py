from collections.abc import AsyncGenerator

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import normalize_asyncpg_url, settings


class Base(DeclarativeBase):
    """Base declarative class for all SQLAlchemy ORM models."""


_db_url, _db_connect_args = normalize_asyncpg_url(settings.effective_database_url)
engine = create_async_engine(
    _db_url,
    connect_args=_db_connect_args,
    echo=False,
    pool_size=8,
    max_overflow=4,
    pool_recycle=240,
)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Provide an async database session per request."""
    async with AsyncSessionLocal() as session:
        yield session


async def check_db(session: AsyncSession) -> bool:
    """Verify PostgreSQL connectivity with a lightweight SELECT 1 probe."""
    try:
        await session.execute(text("SELECT 1"))
        return True
    except (SQLAlchemyError, OSError):
        return False
