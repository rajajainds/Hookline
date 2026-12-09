import pytest
from httpx import AsyncClient


@pytest.mark.asyncio
async def test_health_returns_200_and_db_true(client: AsyncClient) -> None:
    """GET /api/health returns 200 with status ok and db true."""
    response = await client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "db": True}
