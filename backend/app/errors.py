import logging

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

log = logging.getLogger("hookline.errors")


class AppError(Exception):
    """Domain or application error rendered using the single API error JSON shape."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        fields: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.fields = fields or {}


class NotFoundError(AppError):
    """Raised when a requested entity does not exist."""

    def __init__(self, message: str = "Resource not found.") -> None:
        super().__init__(status_code=404, code="not_found", message=message)


class SongExistsError(AppError):
    """Raised when creating a song whose youtube_id is already stored."""

    def __init__(self, youtube_id: str, existing_id: str) -> None:
        super().__init__(
            status_code=409,
            code="song_exists",
            message=f"Song with youtube_id '{youtube_id}' already exists.",
            fields={
                "youtube_id": "A song with this YouTube link already exists.",
                "existing_id": existing_id,
            },
        )


class BuiltinVibeError(AppError):
    """Raised when attempting to delete a built-in vibe."""

    def __init__(self, name: str) -> None:
        super().__init__(
            status_code=409,
            code="builtin_vibe",
            message=f"Built-in vibe '{name}' cannot be deleted.",
        )


class VibeExistsError(AppError):
    """Raised when creating or renaming a vibe to an already used name or slug."""

    def __init__(self, name: str) -> None:
        super().__init__(
            status_code=409,
            code="vibe_exists",
            message=f"Vibe '{name}' already exists.",
            fields={"name": "A vibe with this name already exists."},
        )


class DomainValidationError(AppError):
    """Raised when domain invariants fail outside schema parsing."""

    def __init__(
        self,
        fields: dict[str, str],
        message: str = "Check the highlighted fields.",
    ) -> None:
        super().__init__(
            status_code=422,
            code="validation_error",
            message=message,
            fields=fields,
        )


class ApiKeyMissingError(AppError):
    """Raised when an endpoint requires YOUTUBE_API_KEY and none is configured."""

    def __init__(self, message: str = "YOUTUBE_API_KEY is required for this action.") -> None:
        super().__init__(status_code=400, code="api_key_missing", message=message)


class YoutubeUnavailableError(AppError):
    """Raised when upstream YouTube providers fail unexpectedly."""

    def __init__(self, message: str = "YouTube metadata could not be resolved.") -> None:
        super().__init__(status_code=502, code="youtube_unavailable", message=message)


class UnauthorizedError(AppError):
    """Raised when authentication is required or invalid."""

    def __init__(
        self,
        code: str = "unauthorized",
        message: str = "Authentication required.",
    ) -> None:
        super().__init__(status_code=401, code=code, message=message)


class ForbiddenError(AppError):
    """Raised when the caller lacks required admin privileges."""

    def __init__(self, message: str = "Admin access required.") -> None:
        super().__init__(status_code=403, code="forbidden", message=message)


class AuthNotConfiguredError(AppError):
    """Raised when Google OAuth or Admin password is not configured."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(status_code=400, code=code, message=message)


def _error_payload(code: str, message: str, fields: dict[str, str] | None = None) -> dict:
    return {
        "error": {
            "code": code,
            "message": message,
            "fields": fields or {},
        }
    }


def register_error_handlers(app: FastAPI) -> None:
    """Attach global exception handlers producing the uniform SRS error shape."""

    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=_error_payload(exc.code, exc.message, exc.fields),
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        _request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        fields: dict[str, str] = {}
        for err in exc.errors():
            loc = [
                str(part) for part in err.get("loc", ()) if part not in ("body", "query", "path")
            ]
            field_name = loc[-1] if loc else "_root"
            fields[field_name] = err.get("msg", "Invalid value.")
        return JSONResponse(
            status_code=422,
            content=_error_payload("validation_error", "Check the highlighted fields.", fields),
        )

    @app.exception_handler(HTTPException)
    async def handle_http_exception(_request: Request, exc: HTTPException) -> JSONResponse:
        code = "not_found" if exc.status_code == 404 else "http_error"
        return JSONResponse(
            status_code=exc.status_code,
            content=_error_payload(code, str(exc.detail)),
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, _exc: Exception) -> JSONResponse:
        log.exception(
            "event=unhandled_error rid=%s path=%s",
            getattr(request.state, "rid", "-"),
            request.url.path,
        )
        return JSONResponse(
            status_code=500,
            content=_error_payload("server_error", "Internal server error."),
        )
