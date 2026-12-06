import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.schemas.catalog import VibeCreate, VibeListResponse, VibeResponse, VibeUpdate
from app.security import etag_response
from app.services.auth import require_admin
from app.services.catalog import CatalogService

router = APIRouter(prefix="/vibes", tags=["vibes"])


def _get_service(db: Annotated[AsyncSession, Depends(get_db)]) -> CatalogService:
    return CatalogService(db)


ServiceDep = Annotated[CatalogService, Depends(_get_service)]


@router.get("", response_model=VibeListResponse)
async def list_vibes(
    request: Request,
    service: ServiceDep,
    language: Annotated[list[str] | None, Query()] = None,
) -> Response:
    """List vibes with playable song counts, optionally filtered by language."""
    return etag_response(request, await service.list_vibes(language=language))


@router.post(
    "",
    response_model=VibeResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_admin)],
)
async def create_vibe(payload: VibeCreate, service: ServiceDep) -> VibeResponse:
    """Create a custom vibe (Admin only)."""
    return await service.create_vibe(payload)


@router.patch("/{vibe_id}", response_model=VibeResponse, dependencies=[Depends(require_admin)])
async def update_vibe(
    vibe_id: uuid.UUID,
    payload: VibeUpdate,
    service: ServiceDep,
) -> VibeResponse:
    """Rename a custom vibe or update its theme (Admin only)."""
    return await service.update_vibe(vibe_id, payload)


@router.delete(
    "/{vibe_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_admin)],
)
async def delete_vibe(vibe_id: uuid.UUID, service: ServiceDep) -> Response:
    """Delete a custom vibe tag (Admin only; built-in vibes return 409 builtin_vibe)."""
    await service.delete_vibe(vibe_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
