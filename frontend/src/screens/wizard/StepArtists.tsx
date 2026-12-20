import { useState } from "react";

import { useArtists } from "../../api/vibes";
import { Chip } from "../../components/Chip";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { useWizardStore } from "../../store/useWizard";

const INITIAL_ARTIST_LIMIT = 24;

export function StepArtists() {
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [showAll, setShowAll] = useState(false);
  const languages = useWizardStore((s) => s.languages);
  const vibes = useWizardStore((s) => s.vibes);
  const selected = useWizardStore((s) => s.artists);
  const toggleArtist = useWizardStore((s) => s.toggleArtist);
  const clearArtists = useWizardStore((s) => s.clearArtists);
  const setStep = useWizardStore((s) => s.setStep);

  const artistsQuery = useArtists({ languages, vibes, q: debouncedSearch });
  const items = artistsQuery.data?.items ?? [];

  const isSearching = search.trim().length > 0;
  const visibleItems = isSearching || showAll ? items : items.slice(0, INITIAL_ARTIST_LIMIT);
  const hasHidden = !isSearching && items.length > INITIAL_ARTIST_LIMIT;

  const handleSkip = () => {
    clearArtists();
    setStep(4);
  };

  return (
    <section aria-labelledby="step-artists-title" className="hl-wizard-step">
      <div className="hl-wizard-head">
        <h1 id="step-artists-title" className="hl-title hl-title--poster">
          WHO&apos;S ON THE GUEST LIST?
        </h1>
        <p className="hl-subtitle">
          Optional: pick favourite artists to boost their odds 3x, or skip for a surprise mix.
        </p>
      </div>

      <div className="hl-filters">
        <input
          type="search"
          aria-label="Search artists"
          placeholder="Find any artist..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: "100%", maxWidth: 420 }}
        />
      </div>

      {artistsQuery.isError && (
        <div className="hl-alert" role="alert">
          <span>Could not load artists.</span>
          <button
            type="button"
            className="hl-secondary-btn"
            onClick={() => void artistsQuery.refetch()}
          >
            Retry
          </button>
        </div>
      )}

      {artistsQuery.isLoading ? (
        <p className="hl-muted-text">Loading artists...</p>
      ) : visibleItems.length === 0 ? (
        <div className="hl-empty">
          <p className="hl-muted-text">
            No matching artists found for the chosen languages and vibes.
          </p>
        </div>
      ) : (
        <>
          <div className="hl-chip-group hl-chip-group--dense">
            {visibleItems.map((artist) => (
              <Chip
                key={artist.id}
                label={artist.name}
                count={artist.song_count}
                selected={selected.includes(artist.name)}
                onClick={() => toggleArtist(artist.name)}
              />
            ))}
          </div>
          {hasHidden && (
            <div className="hl-artist-more-row">
              <button
                type="button"
                className="hl-ghost-btn"
                onClick={() => setShowAll((prev) => !prev)}
              >
                {showAll ? "Show fewer artists" : `Show all ${items.length} artists`}
              </button>
            </div>
          )}
        </>
      )}

      <div className="hl-wizard-float-cta">
        <button type="button" className="hl-secondary-btn" onClick={handleSkip}>
          Skip, surprise me
        </button>
        <button
          type="button"
          className="hl-primary-btn hl-btn--hero hl-fab-next"
          onClick={() => setStep(4)}
        >
          Next →
        </button>
      </div>
    </section>
  );
}
