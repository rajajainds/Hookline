import uuid

from app.services.queue_builder import CandidateSong, QueueFilters, build_queue


def _song(
    idx: int,
    *,
    language: str = "Hindi",
    artists: list[str] | None = None,
    vibes: list[str] | None = None,
    energy: int = 2,
    is_blocked: bool = False,
    embeddable: bool = True,
    needs_tuning: bool = False,
) -> CandidateSong:
    return CandidateSong(
        id=uuid.UUID(int=idx + 1),
        youtube_id=f"vid{idx:08d}",
        title=f"Song {idx}",
        language=language,
        artists=artists or [f"Artist {idx}"],
        vibes=vibes or ["Party"],
        energy=energy,
        duration_sec=200,
        hook_start_sec=30.0,
        hook_end_sec=90.0,
        is_blocked=is_blocked,
        embeddable=embeddable,
        needs_tuning=needs_tuning,
    )


def test_build_queue_filters_duplicates_limits_and_determinism() -> None:
    """Queue respects limit, excludes, languages, vibes, playable flags, and seed."""
    candidates = [
        _song(1, language="Hindi", vibes=["Party"]),
        _song(2, language="Hindi", vibes=["Sad"]),
        _song(3, language="Tamil", vibes=["Party"]),
        _song(4, language="Hindi", vibes=["Party"], is_blocked=True),
        _song(5, language="Hindi", vibes=["Party"], embeddable=False),
        _song(6, language="Hindi", vibes=["Party"]),
        _song(7, language="Hindi", vibes=["Party"]),
    ]
    excluded = {candidates[5].id}
    filters = QueueFilters(
        languages=["Hindi"],
        vibes=["Party"],
        artists=[],
        energy="peak",
        limit=2,
        exclude_ids=excluded,
        seed=42,
    )

    result1, total1 = build_queue(candidates, filters)
    result2, total2 = build_queue(candidates, filters)

    assert total1 == 2
    assert total2 == 2
    assert len(result1) == 2
    assert [s.id for s in result1] == [s.id for s in result2]
    assert len({s.id for s in result1}) == len(result1)
    assert all(s.language == "Hindi" for s in result1)
    assert all("Party" in s.vibes for s in result1)
    assert all(s.id not in excluded for s in result1)


def test_build_queue_favourite_artist_3x_bias_over_200_seeds() -> None:
    """With 3 favourite-artist songs and 30 others, favourites appear in top 10 far more often."""
    favs = [_song(i, artists=["Fav Artist"]) for i in range(3)]
    others = [_song(100 + i, artists=[f"Other {i}"]) for i in range(30)]
    candidates = favs + others
    fav_ids = {s.id for s in favs}

    fav_hits_in_top_10 = 0
    for seed in range(200):
        picked, _ = build_queue(
            candidates,
            QueueFilters(
                languages=["Hindi"],
                vibes=["Party"],
                artists=["Fav Artist"],
                energy="peak",
                limit=30,
                seed=seed,
            ),
        )
        fav_hits_in_top_10 += sum(1 for s in picked[:10] if s.id in fav_ids)

    # Pure chance would be 3 * (10/33) * 200 ~= 182 hits; 3x bias should be > 280
    assert fav_hits_in_top_10 > 280


def test_build_queue_energy_arcs_and_artist_spacing() -> None:
    """only_bangers puts 3s before <3, warming_up builds low-to-high, no adjacent primary artist."""
    candidates = [
        _song(1, energy=1, artists=["Artist A"]),
        _song(2, energy=2, artists=["Artist A"]),
        _song(3, energy=3, artists=["Artist A"]),
        _song(4, energy=1, artists=["Artist B"]),
        _song(5, energy=2, artists=["Artist C"]),
        _song(6, energy=3, artists=["Artist D"]),
        _song(7, energy=3, artists=["Artist E"]),
        _song(8, energy=2, artists=["Artist F"]),
        _song(9, energy=1, artists=["Artist G"]),
    ]

    bangers, _ = build_queue(
        candidates,
        QueueFilters(
            languages=["Hindi"], vibes=["Party"], artists=[], energy="only_bangers", seed=7
        ),
    )
    energies_bangers = [s.energy for s in bangers]
    first_non_three = next(
        (i for i, e in enumerate(energies_bangers) if e < 3), len(energies_bangers)
    )
    assert all(e == 3 for e in energies_bangers[:first_non_three])
    assert all(e < 3 for e in energies_bangers[first_non_three:])

    # No two adjacent songs share primary artist when avoidable
    for prev, curr in zip(bangers, bangers[1:], strict=False):
        assert prev.artists[0] != curr.artists[0]

    warming, _ = build_queue(
        candidates,
        QueueFilters(languages=["Hindi"], vibes=["Party"], artists=[], energy="warming_up", seed=7),
    )
    first_third_avg = sum(s.energy for s in warming[:3]) / 3
    last_third_avg = sum(s.energy for s in warming[6:]) / 3
    assert first_third_avg <= last_third_avg
