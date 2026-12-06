import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.models import User
from app.schemas.sets import (
    SetCreateRequest,
    SetDetailResponse,
    SetListResponse,
    SetPreviewRequest,
    SetPreviewResponse,
    SetUpdateRequest,
)
from app.services.auth import require_google_user
from app.services.sets import SetsService

router = APIRouter(prefix="/sets", tags=["sets"])


def _get_service(db: Annotated[AsyncSession, Depends(get_db)]) -> SetsService:
    return SetsService(db)


ServiceDep = Annotated[SetsService, Depends(_get_service)]
GoogleUserDep = Annotated[User, Depends(require_google_user)]


@router.post("/preview", response_model=SetPreviewResponse)
async def preview_set(payload: SetPreviewRequest, service: ServiceDep) -> SetPreviewResponse:
    """Build an ordered set preview from wizard criteria."""
    return await service.preview_set(payload)


@router.get("", response_model=SetListResponse)
async def list_sets(service: ServiceDep, user: GoogleUserDep) -> SetListResponse:
    """List saved sets belonging to the signed-in Google user."""
    return await service.list_sets(user_id=user.id)


@router.post("", response_model=SetDetailResponse, status_code=status.HTTP_201_CREATED)
async def create_set(
    payload: SetCreateRequest,
    service: ServiceDep,
    user: GoogleUserDep,
) -> SetDetailResponse:
    """Save a set with ordered songs and wizard config for the signed-in Google user."""
    return await service.create_set(payload, user_id=user.id)


@router.get("/{set_id}", response_model=SetDetailResponse)
async def get_set(
    set_id: uuid.UUID,
    service: ServiceDep,
    user: GoogleUserDep,
) -> SetDetailResponse:
    """Load a saved set owned by the signed-in Google user."""
    return await service.get_set(set_id, user_id=user.id)


@router.patch("/{set_id}", response_model=SetDetailResponse)
async def update_set(
    set_id: uuid.UUID,
    payload: SetUpdateRequest,
    service: ServiceDep,
    user: GoogleUserDep,
) -> SetDetailResponse:
    """Rename or update a saved set owned by the signed-in Google user."""
    return await service.update_set(set_id, payload, user_id=user.id)


@router.delete("/{set_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_set(
    set_id: uuid.UUID,
    service: ServiceDep,
    user: GoogleUserDep,
) -> Response:
    """Delete a saved set owned by the signed-in Google user."""
    await service.delete_set(set_id, user_id=user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
