import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.schemas.sets import (
    SessionCreateRequest,
    SessionEventCreate,
    SessionEventResponse,
    SessionResponse,
    SessionSummaryResponse,
)
from app.services.sessions import SessionsService

router = APIRouter(prefix="/sessions", tags=["sessions"])


def _get_service(db: Annotated[AsyncSession, Depends(get_db)]) -> SessionsService:
    return SessionsService(db)


ServiceDep = Annotated[SessionsService, Depends(_get_service)]


@router.post("", response_model=SessionResponse, status_code=status.HTTP_201_CREATED)
async def create_session(payload: SessionCreateRequest, service: ServiceDep) -> SessionResponse:
    """Start a live playback session."""
    return await service.create_session(payload)


@router.post(
    "/{session_id}/events",
    response_model=SessionEventResponse,
    status_code=status.HTTP_201_CREATED,
)
async def log_session_event(
    session_id: uuid.UUID,
    payload: SessionEventCreate,
    service: ServiceDep,
) -> SessionEventResponse:
    """Record a playback event during a live session."""
    return await service.log_event(session_id, payload)


@router.post("/{session_id}/end", response_model=SessionResponse)
async def end_session(session_id: uuid.UUID, service: ServiceDep) -> SessionResponse:
    """End a live playback session."""
    return await service.end_session(session_id)


@router.get("/{session_id}/summary", response_model=SessionSummaryResponse)
async def get_session_summary(
    session_id: uuid.UUID,
    service: ServiceDep,
) -> SessionSummaryResponse:
    """Return played/skipped counts and track summary for the End screen."""
    return await service.get_summary(session_id)
