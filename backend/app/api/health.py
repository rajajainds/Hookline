from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import check_db, get_db

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    """Health check response payload."""

    status: str
    db: bool


@router.get("/health", response_model=HealthResponse)
async def get_health(db: Annotated[AsyncSession, Depends(get_db)]) -> HealthResponse:
    """Return service status and database connectivity."""
    db_ok = await check_db(db)
    return HealthResponse(status="ok" if db_ok else "degraded", db=db_ok)
