import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.models.enums import RequestStatus
from app.schemas.requests import (
    SongRequestCreate,
    SongRequestListResponse,
    SongRequestResponse,
    SongRequestUpdate,
)
from app.services.auth import require_admin
from app.services.requests import RequestsService

router = APIRouter(prefix="/requests", tags=["requests"])


def _get_service(db: Annotated[AsyncSession, Depends(get_db)]) -> RequestsService:
    return RequestsService(db)


ServiceDep = Annotated[RequestsService, Depends(_get_service)]


@router.get("", response_model=SongRequestListResponse)
async def list_requests(
    service: ServiceDep,
    status_filter: Annotated[RequestStatus | None, Query(alias="status")] = None,
) -> SongRequestListResponse:
    """List missing song requests."""
    return await service.list_requests(status_filter)


@router.post("", response_model=SongRequestResponse, status_code=status.HTTP_201_CREATED)
async def create_request(
    payload: SongRequestCreate,
    service: ServiceDep,
) -> SongRequestResponse:
    """Submit a missing song request."""
    return await service.create_request(payload)


@router.patch(
    "/{request_id}",
    response_model=SongRequestResponse,
    dependencies=[Depends(require_admin)],
)
async def update_request(
    request_id: uuid.UUID,
    payload: SongRequestUpdate,
    service: ServiceDep,
) -> SongRequestResponse:
    """Update the triage status of a missing song request (Admin only)."""
    return await service.update_request(request_id, payload)
