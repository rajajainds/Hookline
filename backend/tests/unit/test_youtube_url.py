import pytest

from app.errors import DomainValidationError
from app.services.youtube_url import (
    parse_iso8601_duration,
    parse_youtube_url,
    suggest_default_hook,
)


@pytest.mark.parametrize(
    "raw_url",
    [
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "http://youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
        "https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share",
        "https://youtu.be/dQw4w9WgXcQ?si=abcdef",
        "https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RDAMVMdQw4w9WgXcQ",
        "https://www.youtube.com/shorts/dQw4w9WgXcQ",
        "https://www.youtube.com/embed/dQw4w9WgXcQ?autoplay=1",
        "dQw4w9WgXcQ",
    ],
)
def test_parse_youtube_url_extracts_same_id_across_8_shapes(raw_url: str) -> None:
    """All 8 YouTube / YouTube Music URL shapes resolve to the same 11-char video ID."""
    parsed = parse_youtube_url(raw_url)
    assert parsed.kind == "video"
    assert parsed.youtube_id == "dQw4w9WgXcQ"


def test_parse_youtube_url_extracts_playlist_id() -> None:
    """Pure playlist URLs and watch+list URLs capture playlist_id."""
    playlist_only = parse_youtube_url("https://music.youtube.com/playlist?list=PL1234567890")
    assert playlist_only.kind == "playlist"
    assert playlist_only.playlist_id == "PL1234567890"
    assert playlist_only.youtube_id is None

    watch_with_list = parse_youtube_url(
        "https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890"
    )
    assert watch_with_list.kind == "video"
    assert watch_with_list.youtube_id == "dQw4w9WgXcQ"
    assert watch_with_list.playlist_id == "PL1234567890"


@pytest.mark.parametrize(
    "bad_input",
    [
        "",
        "not a url at all",
        "https://vimeo.com/123456789",
    ],
)
def test_parse_youtube_url_rejects_invalid_inputs(bad_input: str) -> None:
    """Garbage or non-YouTube inputs raise DomainValidationError on url."""
    with pytest.raises(DomainValidationError) as exc_info:
        parse_youtube_url(bad_input)
    assert "url" in exc_info.value.fields


@pytest.mark.parametrize(
    ("iso_value", "expected_sec"),
    [
        ("PT4M13S", 253),
        ("PT1H2M3S", 3723),
        ("PT45S", 45),
        ("PT3M", 180),
        ("PT1H", 3600),
    ],
)
def test_parse_iso8601_duration(iso_value: str, expected_sec: int) -> None:
    """ISO 8601 YouTube durations convert accurately to integer seconds."""
    assert parse_iso8601_duration(iso_value) == expected_sec


@pytest.mark.parametrize(
    ("duration_sec", "expected_start", "expected_end"),
    [
        (250, 50.0, 110.0),
        (70, 14.0, 65.0),
        (300, 60.0, 120.0),
    ],
)
def test_suggest_default_hook_fr_lib_04(
    duration_sec: int,
    expected_start: float,
    expected_end: float,
) -> None:
    """Default hook starts at 20% of duration, length 60s, capped at duration - 5s."""
    start, end = suggest_default_hook(duration_sec)
    assert start == expected_start
    assert end == expected_end
