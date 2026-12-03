import uuid

from pydantic import BaseModel, Field


class AuthConfigResponse(BaseModel):
    """Public auth capability flags returned to the frontend."""

    google_enabled: bool
    google_client_id: str | None = None
    admin_configured: bool


class UserResponse(BaseModel):
    """Authenticated Google user profile."""

    id: uuid.UUID
    email: str
    name: str
    picture_url: str | None = None


class AuthMeResponse(BaseModel):
    """Current caller auth state (Google user and/or Admin)."""

    user: UserResponse | None = None
    is_admin: bool


class GoogleLoginRequest(BaseModel):
    """Payload containing Google Identity Services ID token."""

    id_token: str = Field(min_length=1)


class GoogleLoginResponse(BaseModel):
    """Response after verifying Google Sign-In."""

    user: UserResponse


class AdminLoginRequest(BaseModel):
    """Secret password login payload for the Admin Panel."""

    password: str = Field(min_length=1)


class AdminLoginResponse(BaseModel):
    """Admin authentication status response."""

    is_admin: bool
