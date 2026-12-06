from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.models import User
from app.schemas.export_import import ExportBundle, ImportSummaryResponse
from app.services.auth import get_optional_user, require_admin
from app.services.export_import import ExportImportService

router = APIRouter(tags=["backup"])


def _get_service(db: Annotated[AsyncSession, Depends(get_db)]) -> ExportImportService:
    return ExportImportService(db)


ServiceDep = Annotated[ExportImportService, Depends(_get_service)]


@router.get("/export", response_model=ExportBundle, dependencies=[Depends(require_admin)])
async def export_library(service: ServiceDep) -> ExportBundle:
    """Export the full library, vibes, saved sets, and settings as JSON (Admin only)."""
    return await service.export_all()


@router.post("/import", response_model=ImportSummaryResponse, dependencies=[Depends(require_admin)])
async def import_library(
    payload: ExportBundle,
    service: ServiceDep,
    user: Annotated[User | None, Depends(get_optional_user)],
) -> ImportSummaryResponse:
    """Import and merge a library/sets backup JSON bundle (Admin only)."""
    return await service.import_all(payload, user_id=user.id if user is not None else None)
