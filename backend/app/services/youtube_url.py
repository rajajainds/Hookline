import re
from dataclasses import dataclass
from typing import Literal
from urllib.parse import parse_qs, urlparse

from app.errors import DomainValidationError

_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_ISO_DURATION_RE = re.compile(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")
_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "www.youtu.be",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
}


@dataclass(frozen=True)
class ParsedYouTubeRef:
    """Normalized reference extracted from a YouTube or YouTube Music URL."""

    kind: Literal["video", "playlist"]
    youtube_id: str | None
    playlist_id: str | None


_MAX_URL_LEN = 2048


def parse_youtube_url(raw: str) -> ParsedYouTubeRef:
    """Extract a YouTube video ID and/or playlist ID from supported URL shapes."""
    if not isinstance(raw, str) or len(raw) > _MAX_URL_LEN:
        raise DomainValidationError(fields={"url": "Link is too long."})
    text = raw.strip()
    if not text:
        raise DomainValidationError(fields={"url": "Paste a YouTube or YouTube Music link."})

    if _VIDEO_ID_RE.match(text):
        return ParsedYouTubeRef(kind="video", youtube_id=text, playlist_id=None)

    candidate = text if "://" in text else f"https://{text}"
    try:
        parsed = urlparse(candidate)
        port = parsed.port
    except ValueError as exc:
        raise DomainValidationError(
            fields={"url": "Enter a valid youtube.com, youtu.be, or music.youtube.com link."}
        ) from exc

    if parsed.scheme not in {"http", "https"} or port is not None or "@" in parsed.netloc:
        raise DomainValidationError(
            fields={"url": "Enter a valid youtube.com, youtu.be, or music.youtube.com link."}
        )

    host = (parsed.hostname or "").lower()
    if host not in _YOUTUBE_HOSTS:
        raise DomainValidationError(
            fields={"url": "Enter a valid youtube.com, youtu.be, or music.youtube.com link."}
        )

    query = parse_qs(parsed.query)
    playlist_id = query.get("list", [None])[0]
    parts = [part for part in parsed.path.split("/") if part]

    video_id: str | None = None
    if host in {"youtu.be", "www.youtu.be"}:
        if parts:
            video_id = parts[0]
    elif parts == ["watch"] or not parts:
        video_id = query.get("v", [None])[0]
    elif len(parts) >= 2 and parts[0] in {"shorts", "embed", "live", "v"}:
        video_id = parts[1]
    elif parts == ["playlist"] and playlist_id:
        return ParsedYouTubeRef(kind="playlist", youtube_id=None, playlist_id=playlist_id)

    if video_id and _VIDEO_ID_RE.match(video_id):
        return ParsedYouTubeRef(kind="video", youtube_id=video_id, playlist_id=playlist_id)

    if playlist_id and not video_id:
        return ParsedYouTubeRef(kind="playlist", youtube_id=None, playlist_id=playlist_id)

    raise DomainValidationError(
        fields={"url": "Could not find a valid 11-character YouTube video ID."}
    )


def parse_iso8601_duration(value: str) -> int:
    """Parse an ISO 8601 YouTube duration (e.g., PT4M13S) into integer seconds."""
    match = _ISO_DURATION_RE.match(value.strip())
    if not match:
        raise ValueError(f"Unsupported ISO 8601 duration: {value!r}")
    hours = int(match.group(1) or 0)
    minutes = int(match.group(2) or 0)
    seconds = int(match.group(3) or 0)
    return hours * 3600 + minutes * 60 + seconds


def suggest_default_hook(duration_sec: int) -> tuple[float, float]:
    """Compute FR-LIB-04 default hook: start at 20%, length 60s, end <= duration - 5s."""
    if duration_sec <= 5:
        return (0.0, float(max(duration_sec, 0)))

    cap_end = float(max(5, duration_sec - 5))
    start = round(duration_sec * 0.2, 2)
    end = min(round(start + 60.0, 2), cap_end)
    if end - start < 5.0:
        start = round(max(0.0, end - 5.0), 2)
    return (start, end)


def clean_channel_to_artist(channel: str | None) -> str:
    """Normalize a YouTube channel title (stripping ' - Topic') into an artist name."""
    if not channel:
        return "Unknown Artist"
    cleaned = channel.strip()
    if cleaned.endswith(" - Topic"):
        cleaned = cleaned[: -len(" - Topic")].strip()
    return cleaned or "Unknown Artist"
