"""OWASP Top 10:2025 edge security middleware, body limits, rate limiting, and logging."""

import hashlib
import json
import logging
import time
import uuid
from collections import defaultdict, deque
from typing import Any

from fastapi import FastAPI, Request, Response
from pydantic import BaseModel
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.config import Settings

log = logging.getLogger("hookline.security")
UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def _security_error(
    status_code: int,
    code: str,
    message: str,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    return JSONResponse(
        {"error": {"code": code, "message": message, "fields": {}}},
        status_code=status_code,
        headers=headers,
    )


def log_security_event(request: Request, event: str, **fields: Any) -> None:
    """A09: emit structured security log with request id and zero secrets/bodies."""
    rid = getattr(request.state, "rid", "-")
    extra = " ".join(f"{k}={v}" for k, v in fields.items())
    log.warning(
        "event=%s rid=%s method=%s path=%s %s",
        event,
        rid,
        request.method,
        request.url.path,
        extra,
    )


class RateLimiter:
    """Sliding 60s window limiter per client IP and route bucket (A06)."""

    def __init__(self, limits: dict[str, int]) -> None:
        self.limits = limits
        self.hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
        self.validation_hits: deque[float] = deque()

    def check(self, client: str, bucket: str) -> int:
        """Return 0 when allowed, or Retry-After seconds when limit is exceeded."""
        limit = self.limits.get(bucket, 600)
        if limit <= 0:
            return 0
        now = time.monotonic()
        q = self.hits[(client, bucket)]
        while q and now - q[0] > 60.0:
            q.popleft()
        if len(q) >= limit:
            return max(1, int(60.0 - (now - q[0])))
        q.append(now)
        return 0

    def record_validation_failure(self) -> bool:
        """Return True if validation failures spike >= 10 in 60s (A09)."""
        now = time.monotonic()
        while self.validation_hits and now - self.validation_hits[0] > 60.0:
            self.validation_hits.popleft()
        self.validation_hits.append(now)
        return len(self.validation_hits) >= 10

    def reset(self) -> None:
        """Clear counters (used by test fixtures)."""
        self.hits.clear()
        self.validation_hits.clear()


def bucket_for(request: Request) -> str:
    """Assign route bucket for rate limiting."""
    path = request.url.path
    if path.startswith("/api/youtube/resolve") or path.startswith("/api/youtube/playlist-import"):
        return "resolve"
    if path.startswith("/api/auth/"):
        return "auth"
    return "write" if request.method in UNSAFE_METHODS else "read"


class _TooLarge(Exception):
    pass


class BodyLimitMiddleware:
    """Pure ASGI body size guard covering both Content-Length and chunked streams (A06/A10)."""

    def __init__(
        self,
        app: ASGIApp,
        max_bytes: int,
        path_limits: dict[str, int] | None = None,
    ) -> None:
        self.app = app
        self.max_bytes = max_bytes
        self.path_limits = path_limits or {}

    def _limit_for(self, path: str) -> int:
        for prefix, limit in self.path_limits.items():
            if path.startswith(prefix):
                return limit
        return self.max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        limit = self._limit_for(scope.get("path", ""))
        headers = dict(scope.get("headers") or [])
        cl = headers.get(b"content-length")
        if cl and cl.isdigit() and int(cl) > limit:
            await self._reject(send)
            return

        seen = 0

        async def limited_receive() -> dict[str, Any]:
            nonlocal seen
            msg = await receive()
            if msg["type"] == "http.request":
                seen += len(msg.get("body", b""))
                if seen > limit:
                    raise _TooLarge()
            return msg

        try:
            await self.app(scope, limited_receive, send)
        except _TooLarge:
            await self._reject(send)

    async def _reject(self, send: Send) -> None:
        body = json.dumps(
            {
                "error": {
                    "code": "payload_too_large",
                    "message": "Request body is too large.",
                    "fields": {},
                }
            }
        ).encode()
        await send(
            {
                "type": "http.response.start",
                "status": 413,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode()),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})


def etag_response(request: Request, payload: BaseModel) -> Response:
    """Serialize model once, emit strong ETag, and return 304 on If-None-Match (NET-3)."""
    raw = payload.model_dump_json().encode("utf-8")
    etag = '"' + hashlib.sha256(raw).hexdigest()[:16] + '"'
    headers = {"ETag": etag, "Cache-Control": "private, max-age=5"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=304, headers=headers)
    return Response(content=raw, media_type="application/json", headers=headers)


def _apply_security_headers(response: Any, rid: str) -> None:
    response.headers["X-Request-ID"] = rid
    response.headers["Content-Security-Policy"] = (
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    )
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cross-Origin-Resource-Policy"] = "same-site"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if "cache-control" not in response.headers:
        response.headers["Cache-Control"] = "no-store"


def install_security_middleware(app: FastAPI, app_settings: Settings) -> RateLimiter:
    """Attach Host, Origin, Content-Type, RateLimiter, X-Request-ID, and security headers."""
    limiter = RateLimiter(app_settings.rate_limits)
    app.state.rate_limiter = limiter

    @app.middleware("http")
    async def security_guard(request: Request, call_next: Any) -> Any:
        rid = uuid.uuid4().hex[:12]
        request.state.rid = rid
        start = time.perf_counter()

        host = (request.headers.get("host") or "").split(":")[0].lower()
        if host not in app_settings.allowed_hosts_set:
            log_security_event(request, "host_rejected", host=host[:60])
            resp = _security_error(400, "bad_host", "Unexpected Host header.")
            _apply_security_headers(resp, rid)
            return resp

        if request.method in UNSAFE_METHODS:
            origin = request.headers.get("origin")
            if origin is not None and origin not in app_settings.cors_origins_list:
                log_security_event(request, "origin_rejected", origin=origin[:80])
                resp = _security_error(403, "bad_origin", "Cross-site request refused.")
                _apply_security_headers(resp, rid)
                return resp

            cl = request.headers.get("content-length", "0")
            has_body = (cl != "0" and cl != "") or ("transfer-encoding" in request.headers)
            if has_body:
                ctype = request.headers.get("content-type", "").split(";")[0].strip().lower()
                if ctype != "application/json":
                    resp = _security_error(
                        415,
                        "unsupported_media_type",
                        "Use application/json.",
                    )
                    _apply_security_headers(resp, rid)
                    return resp

        client = request.client.host if request.client else "unknown"
        bucket = bucket_for(request)
        wait = limiter.check(client, bucket)
        if wait:
            log_security_event(request, "rate_limited", bucket=bucket)
            resp = _security_error(
                429,
                "rate_limited",
                "Too many requests.",
                {"Retry-After": str(wait)},
            )
            _apply_security_headers(resp, rid)
            return resp

        response = await call_next(request)
        _apply_security_headers(response, rid)
        duration_ms = round((time.perf_counter() - start) * 1000.0, 2)
        if response.status_code == 422 and limiter.record_validation_failure():
            log_security_event(request, "validation_spike", status=422)
        elif response.status_code >= 500:
            log.error(
                "event=server_error rid=%s path=%s status=%s duration_ms=%s",
                rid,
                request.url.path,
                response.status_code,
                duration_ms,
            )
        return response

    return limiter
