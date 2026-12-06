from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from starlette.responses import JSONResponse

from app.api.artists import router as artists_router
from app.api.auth import router as auth_router
from app.api.backup import router as backup_router
from app.api.health import router as health_router
from app.api.languages import router as languages_router
from app.api.requests import router as requests_router
from app.api.sessions import router as sessions_router
from app.api.sets import router as sets_router
from app.api.settings import router as settings_router
from app.api.songs import router as songs_router
from app.api.vibes import router as vibes_router
from app.api.youtube import router as youtube_router
from app.config import Settings, settings
from app.errors import register_error_handlers
from app.security import BodyLimitMiddleware, install_security_middleware


def create_app(app_settings: Settings | None = None) -> FastAPI:
    """Create and configure the FastAPI application."""
    cfg = app_settings or settings
    app = FastAPI(
        title="Hookline API",
        version="0.1.0",
        docs_url="/docs" if cfg.enable_docs else None,
        redoc_url=None,
        openapi_url="/openapi.json" if cfg.enable_docs else None,
        debug=False,
    )
    app.state.settings = cfg
    register_error_handlers(app)

    # Last added middleware executes first on incoming requests
    install_security_middleware(app, cfg)
    app.add_middleware(
        BodyLimitMiddleware,
        max_bytes=cfg.max_body_bytes,
        path_limits={"/api/import": cfg.max_import_bytes},
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "If-None-Match", "X-Admin-Token"],
        expose_headers=["ETag", "X-Request-ID", "Retry-After"],
        max_age=600,
    )
    app.add_middleware(GZipMiddleware, minimum_size=500)

    app.include_router(health_router, prefix="/api")
    app.include_router(auth_router, prefix="/api")
    app.include_router(songs_router, prefix="/api")
    app.include_router(youtube_router, prefix="/api")
    app.include_router(vibes_router, prefix="/api")
    app.include_router(languages_router, prefix="/api")
    app.include_router(artists_router, prefix="/api")
    app.include_router(sets_router, prefix="/api")
    app.include_router(sessions_router, prefix="/api")
    app.include_router(requests_router, prefix="/api")
    app.include_router(settings_router, prefix="/api")
    app.include_router(backup_router, prefix="/api")

    if cfg.enable_test_routes:

        @app.get("/api/_qa_boom")
        async def _qa_boom() -> JSONResponse:
            raise RuntimeError("secret internals: " + (cfg.youtube_api_key or "none"))

    return app


app = create_app()
