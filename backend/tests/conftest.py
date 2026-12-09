from collections.abc import AsyncGenerator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import settings
from app.db import get_db
from app.main import app
from app.models import User
from app.services.auth import issue_admin_token, issue_user_token


@pytest.fixture(autouse=True)
def _qa_test_env():
    """Allow HTTPX test host and reset in-memory rate limits cleanly between tests."""
    prev_hosts = settings.allowed_hosts
    if "test" not in settings.allowed_hosts_set:
        settings.allowed_hosts = f"{prev_hosts},test"
    limiter = getattr(app.state, "rate_limiter", None)
    if limiter is not None:
        limiter.reset()
    yield
    settings.allowed_hosts = prev_hosts


@pytest.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    """Yield an async database session connected to the test database."""
    engine = create_async_engine(settings.test_database_url, echo=False)
    session_factory = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
    async with session_factory() as session:
        yield session
    await engine.dispose()


@pytest.fixture
async def client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    """Yield an anonymous HTTPX AsyncClient wired to the FastAPI app with test DB override."""

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
    app.dependency_overrides.clear()


@pytest.fixture
async def admin_client(db_session: AsyncSession) -> AsyncGenerator[AsyncClient, None]:
    """Yield an HTTPX AsyncClient authenticated as Admin via X-Admin-Token."""

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(
        transport=transport,
        base_url="http://test",
        headers={"X-Admin-Token": issue_admin_token()},
    ) as ac:
        yield ac
    app.dependency_overrides.clear()


@pytest.fixture
async def test_user(db_session: AsyncSession) -> User:
    """Create a Google-authenticated user row in the test DB."""
    user = User(
        google_sub="google-sub-test-user-1",
        email="dj1@example.com",
        name="DJ One",
        picture_url=None,
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.fixture
async def user_client(
    db_session: AsyncSession,
    test_user: User,
) -> AsyncGenerator[AsyncClient, None]:
    """Yield an HTTPX AsyncClient authenticated as both a Google user and Admin for setup."""

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(
        transport=transport,
        base_url="http://test",
        headers={
            "Authorization": f"Bearer {issue_user_token(test_user.id)}",
            "X-Admin-Token": issue_admin_token(),
        },
    ) as ac:
        yield ac
    app.dependency_overrides.clear()
