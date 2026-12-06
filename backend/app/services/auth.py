import base64
import hashlib
import hmac
import json
import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Literal

import httpx
from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_db
from app.errors import AuthNotConfiguredError, ForbiddenError, UnauthorizedError
from app.models import User

GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"
USER_COOKIE_NAME = "hl_user"
ADMIN_COOKIE_NAME = "hl_admin"
USER_TOKEN_TTL_SEC = 60 * 60 * 24 * 7
ADMIN_TOKEN_TTL_SEC = 60 * 60 * 12


@dataclass(frozen=True)
class GoogleProfile:
    """Verified identity fields returned by Google token verification."""

    sub: str
    email: str
    name: str
    picture_url: str | None


def _b64_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(f"{encoded}{padding}".encode("ascii"))


def _sign_payload(payload: dict[str, object]) -> str:
    body = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    body_b64 = _b64_encode(body)
    sig = hmac.new(
        settings.auth_secret_key.encode("utf-8"),
        body_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{body_b64}.{_b64_encode(sig)}"


def _verify_token(token: str, expected_type: Literal["user", "admin"]) -> dict[str, object] | None:
    if "." not in token:
        return None
    body_b64, sig_b64 = token.split(".", 1)
    expected_sig = hmac.new(
        settings.auth_secret_key.encode("utf-8"),
        body_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    try:
        provided_sig = _b64_decode(sig_b64)
    except Exception:
        return None
    if not hmac.compare_digest(expected_sig, provided_sig):
        return None

    try:
        payload = json.loads(_b64_decode(body_b64).decode("utf-8"))
    except Exception:
        return None

    if not isinstance(payload, dict) or payload.get("typ") != expected_type:
        return None

    exp = payload.get("exp")
    if not isinstance(exp, (int, float)) or exp <= time.time():
        return None

    return payload


def issue_user_token(user_id: uuid.UUID) -> str:
    """Create an HMAC-signed session token for a Google-authenticated user."""
    return _sign_payload(
        {
            "typ": "user",
            "sub": str(user_id),
            "exp": int(time.time()) + USER_TOKEN_TTL_SEC,
        }
    )


def verify_user_token(token: str) -> uuid.UUID | None:
    """Extract and validate a user UUID from a signed user session token."""
    payload = _verify_token(token, "user")
    if payload is None:
        return None
    sub = payload.get("sub")
    if not isinstance(sub, str):
        return None
    try:
        return uuid.UUID(sub)
    except ValueError:
        return None


def issue_admin_token() -> str:
    """Create an HMAC-signed session token for the admin panel."""
    return _sign_payload(
        {
            "typ": "admin",
            "exp": int(time.time()) + ADMIN_TOKEN_TTL_SEC,
        }
    )


def verify_admin_token(token: str) -> bool:
    """Validate an admin session token."""
    return _verify_token(token, "admin") is not None


def verify_admin_password(submitted_password: str) -> None:
    """Verify submitted password against ADMIN_PASSWORD in constant time."""
    configured = settings.admin_password
    if not configured:
        raise AuthNotConfiguredError(
            "admin_not_configured",
            "Admin password is not configured. Set ADMIN_PASSWORD in backend/.env.",
        )

    expected_digest = hashlib.sha256(configured.encode("utf-8")).digest()
    submitted_digest = hashlib.sha256(submitted_password.encode("utf-8")).digest()
    if not hmac.compare_digest(expected_digest, submitted_digest):
        raise UnauthorizedError("invalid_admin_password", "Incorrect admin password.")


async def verify_google_id_token(
    id_token: str,
    http_client: httpx.AsyncClient,
) -> GoogleProfile:
    """Verify a Google Identity Services ID token via Google's tokeninfo endpoint."""
    client_id = settings.google_client_id.strip()
    if not client_id:
        raise AuthNotConfiguredError(
            "google_not_configured",
            "Google Login is not configured. Set GOOGLE_CLIENT_ID in backend/.env.",
        )

    try:
        response = await http_client.get(GOOGLE_TOKENINFO_URL, params={"id_token": id_token})
    except httpx.HTTPError as exc:
        raise UnauthorizedError(
            "google_verify_failed",
            "Could not verify Google sign-in token.",
        ) from exc

    if response.status_code != 200:
        raise UnauthorizedError("invalid_google_token", "Invalid or expired Google sign-in token.")

    claims = response.json()
    if claims.get("aud") != client_id:
        raise UnauthorizedError("invalid_google_token", "Google token audience mismatch.")

    if claims.get("iss") not in {"accounts.google.com", "https://accounts.google.com"}:
        raise UnauthorizedError("invalid_google_token", "Unexpected Google token issuer.")

    email_verified = claims.get("email_verified")
    if email_verified not in (True, "true", "True"):
        raise UnauthorizedError("invalid_google_token", "Google account email is not verified.")

    try:
        exp = int(claims.get("exp", 0))
    except (TypeError, ValueError):
        exp = 0
    if exp <= time.time():
        raise UnauthorizedError("invalid_google_token", "Google sign-in token has expired.")

    sub = str(claims.get("sub") or "").strip()
    email = str(claims.get("email") or "").strip()
    if not sub or not email:
        raise UnauthorizedError("invalid_google_token", "Google token missing required identity.")

    name = str(claims.get("name") or email.split("@", 1)[0]).strip()
    picture = claims.get("picture")
    picture_url = str(picture).strip() if isinstance(picture, str) and picture.strip() else None
    return GoogleProfile(sub=sub, email=email, name=name, picture_url=picture_url)


async def upsert_google_user(session: AsyncSession, profile: GoogleProfile) -> User:
    """Create or update the User row corresponding to a verified Google account."""
    stmt = select(User).where(User.google_sub == profile.sub)
    user = (await session.execute(stmt)).scalar_one_or_none()
    now = datetime.now(UTC)

    if user is None:
        user = User(
            google_sub=profile.sub,
            email=profile.email,
            name=profile.name,
            picture_url=profile.picture_url,
            last_login_at=now,
        )
        session.add(user)
    else:
        user.email = profile.email
        user.name = profile.name
        user.picture_url = profile.picture_url
        user.last_login_at = now

    await session.commit()
    await session.refresh(user)
    return user


def _extract_user_token(request: Request) -> str | None:
    cookie_token = request.cookies.get(USER_COOKIE_NAME)
    if cookie_token:
        return cookie_token
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[7:].strip()
    return None


def _extract_admin_token(request: Request) -> str | None:
    cookie_token = request.cookies.get(ADMIN_COOKIE_NAME)
    if cookie_token:
        return cookie_token
    header_token = request.headers.get("X-Admin-Token", "").strip()
    return header_token or None


async def get_optional_user(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> User | None:
    """Return the signed-in Google User if a valid session token is present, else None."""
    token = _extract_user_token(request)
    if not token:
        return None
    user_id = verify_user_token(token)
    if user_id is None:
        return None
    return (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()


async def require_google_user(
    user: Annotated[User | None, Depends(get_optional_user)],
) -> User:
    """Require a valid Google-authenticated User, raising 401 otherwise."""
    if user is None:
        raise UnauthorizedError(
            "google_login_required", "Sign in with Google to save or view sets."
        )
    return user


def is_admin_request(request: Request) -> bool:
    """Return True if the request carries a valid Admin session token."""
    token = _extract_admin_token(request)
    return bool(token and verify_admin_token(token))


async def require_admin(request: Request) -> None:
    """Require a valid Admin session token, raising 403 otherwise."""
    if not is_admin_request(request):
        raise ForbiddenError("Admin password login is required for this action.")
