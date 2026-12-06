import heapq
import random
import uuid
from dataclasses import dataclass, field


@dataclass(frozen=True, slots=True)
class CandidateSong:
    """Lightweight song projection passed into the pure queue builder."""

    id: uuid.UUID
    youtube_id: str
    title: str
    language: str
    artists: list[str]
    vibes: list[str]
    energy: int
    duration_sec: int
    hook_start_sec: float
    hook_end_sec: float
    is_blocked: bool = False
    embeddable: bool = True
    needs_tuning: bool = False


@dataclass(frozen=True)
class QueueFilters:
    """Wizard selections and generation parameters for build_queue."""

    languages: list[str]
    vibes: list[str]
    artists: list[str]
    energy: str = "peak"
    crowd: str = "medium"
    limit: int = 30
    exclude_ids: set[uuid.UUID] = field(default_factory=set)
    seed: int | None = None


def _primary_artist(song: CandidateSong) -> str | None:
    """Return normalized primary artist or None if missing."""
    return song.artists[0].strip().lower() if song.artists else None


def arc_low_to_high(picked: list[CandidateSong], rng: random.Random) -> list[CandidateSong]:
    """Order tracks into thirds (warming up -> mid -> high energy), shuffled inside each."""
    if len(picked) <= 1:
        return list(picked)
    ordered = sorted(picked, key=lambda song: song.energy)
    n = len(ordered)
    cut1 = n // 3
    cut2 = (2 * n) // 3
    first = ordered[:cut1]
    middle = ordered[cut1:cut2]
    last = ordered[cut2:]
    rng.shuffle(first)
    rng.shuffle(middle)
    rng.shuffle(last)
    return first + middle + last


def spread_artists(picked: list[CandidateSong]) -> list[CandidateSong]:
    """Single-pass swap so adjacent tracks avoid sharing the same primary artist."""
    result = list(picked)
    n = len(result)
    for idx in range(1, n):
        prev_artist = _primary_artist(result[idx - 1])
        curr_artist = _primary_artist(result[idx])
        if prev_artist is None or curr_artist != prev_artist:
            continue
        for swap_idx in range(idx + 1, n):
            if _primary_artist(result[swap_idx]) != prev_artist:
                result[idx], result[swap_idx] = result[swap_idx], result[idx]
                break
    return result


def build_queue(
    candidates: list[CandidateSong],
    filters: QueueFilters,
) -> tuple[list[CandidateSong], int]:
    """Pure queue builder implementing SRS Section 8.

    Returns (ordered_queue, total_matching_candidates).
    """
    lang_set = {lang.strip().lower() for lang in filters.languages if lang.strip()}
    vibe_set = {vibe.strip().lower() for vibe in filters.vibes if vibe.strip()}
    artist_set = {artist.strip().lower() for artist in filters.artists if artist.strip()}
    exclude_ids = filters.exclude_ids
    limit = filters.limit

    rng = random.Random(filters.seed)
    rand_fn = rng.random
    heap: list[tuple[float, int, CandidateSong]] = []
    total_candidates = 0
    has_vibes = bool(vibe_set)
    has_fav_artists = bool(artist_set)

    # 1-3. Single-pass filter + weight + bounded min-heap Efraimidis-Spirakis sampling.
    for idx, song in enumerate(candidates):
        if song.is_blocked or not song.embeddable or song.id in exclude_ids:
            continue
        if song.language.lower() not in lang_set:
            continue
        if has_vibes and not any(v.lower() in vibe_set for v in song.vibes):
            continue

        total_candidates += 1
        if limit <= 0:
            continue

        artist_mult = (
            3.0 if has_fav_artists and any(a.lower() in artist_set for a in song.artists) else 1.0
        )
        weight = artist_mult * (0.5 if song.needs_tuning else 1.0)
        key = (rand_fn() or 1e-12) ** (1.0 / weight)
        entry = (key, -idx, song)
        if len(heap) < limit:
            heapq.heappush(heap, entry)
        elif key > heap[0][0]:
            heapq.heapreplace(heap, entry)

    if not heap or limit <= 0:
        return [], total_candidates

    heap.sort(key=lambda item: item[0], reverse=True)
    picked = [item[2] for item in heap]

    # 4. Energy arc ordering.
    if filters.energy == "only_bangers":
        picked = sorted(picked, key=lambda song: -song.energy)
    elif filters.energy == "peak":
        picked = [s for s in picked if s.energy >= 2] + [s for s in picked if s.energy < 2]
    elif filters.energy == "warming_up":
        picked = arc_low_to_high(picked, rng)

    # 5. Primary artist spacing.
    picked = spread_artists(picked)
    return picked, total_candidates
