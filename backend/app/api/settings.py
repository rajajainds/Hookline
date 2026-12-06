from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.schemas.catalog import SettingsPayload
from app.services.settings import SettingsService

router = APIRouter(prefix="/settings", tags=["settings"])


def _get_service(db: Annotated[AsyncSession, Depends(get_db)]) -> SettingsService:
    return SettingsService(db)


ServiceDep = Annotated[SettingsService, Depends(_get_service)]


@router.get("", response_model=SettingsPayload)
async def get_settings(service: ServiceDep) -> SettingsPayload:
    """Return persisted settings with built-in defaults."""
    return await service.get_settings()


@router.put("", response_model=SettingsPayload)
async def update_settings(payload: SettingsPayload, service: ServiceDep) -> SettingsPayload:
    """Validate and save application settings."""
    return await service.update_settings(payload)
