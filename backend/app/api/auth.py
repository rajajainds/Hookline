from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_db
from app.models import User
from app.schemas.auth import (
    AdminLoginRequest,
    AdminLoginResponse,
    AuthConfigResponse,
    AuthMeResponse,
    GoogleLoginRequest,
    GoogleLoginResponse,
    UserResponse,
)
from app.services.auth import (
    ADMIN_COOKIE_NAME,
    ADMIN_TOKEN_TTL_SEC,
    USER_COOKIE_NAME,
    USER_TOKEN_TTL_SEC,
    get_optional_user,
    is_admin_request,
    issue_admin_token,
    issue_user_token,
    upsert_google_user,
    verify_admin_password,
    verify_google_id_token,
)

router = APIRouter(tags=["auth"])


def _make_google_http_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=10.0)


def _to_user_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        email=user.email,
        name=user.name,
        picture_url=user.picture_url,
    )


@router.get("/auth/config", response_model=AuthConfigResponse)
async def get_auth_config() -> AuthConfigResponse:
    """Return public auth configuration flags for the frontend."""
    client_id = settings.google_client_id.strip()
    return AuthConfigResponse(
        google_enabled=bool(client_id),
        google_client_id=client_id or None,
        admin_configured=bool(settings.admin_password),
    )


@router.get("/auth/me", response_model=AuthMeResponse)
async def get_me(
    request: Request,
    user: Annotated[User | None, Depends(get_optional_user)],
) -> AuthMeResponse:
    """Return the active Google user and whether Admin mode is unlocked."""
    return AuthMeResponse(
        user=_to_user_response(user) if user is not None else None,
        is_admin=is_admin_request(request),
    )


@router.post("/auth/google", response_model=GoogleLoginResponse)
async def google_login(
    payload: GoogleLoginRequest,
    response: Response,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> GoogleLoginResponse:
    """Verify a Google ID token, upsert the user, and set an HttpOnly session cookie."""
    http_client = _make_google_http_client()
    try:
        profile = await verify_google_id_token(payload.id_token, http_client)
    finally:
        await http_client.aclose()

    user = await upsert_google_user(db, profile)
    token = issue_user_token(user.id)
    response.set_cookie(
        key=USER_COOKIE_NAME,
        value=token,
        max_age=USER_TOKEN_TTL_SEC,
        httponly=True,
        samesite="lax",
        secure=settings.auth_cookie_secure,
        path="/",
    )
    return GoogleLoginResponse(user=_to_user_response(user))


@router.post("/auth/logout", status_code=204)
async def google_logout(response: Response) -> Response:
    """Clear the Google user session cookie."""
    response.delete_cookie(key=USER_COOKIE_NAME, path="/")
    response.status_code = 204
    return response


@router.post("/admin/login", response_model=AdminLoginResponse)
async def admin_login(payload: AdminLoginRequest, response: Response) -> AdminLoginResponse:
    """Verify the owner's secret password and issue an HttpOnly Admin session cookie."""
    verify_admin_password(payload.password)
    token = issue_admin_token()
    response.set_cookie(
        key=ADMIN_COOKIE_NAME,
        value=token,
        max_age=ADMIN_TOKEN_TTL_SEC,
        httponly=True,
        samesite="lax",
        secure=settings.auth_cookie_secure,
        path="/",
    )
    return AdminLoginResponse(is_admin=True)


@router.post("/admin/logout", status_code=204)
async def admin_logout(response: Response) -> Response:
    """Clear the Admin session cookie."""
    response.delete_cookie(key=ADMIN_COOKIE_NAME, path="/")
    response.status_code = 204
    return response
