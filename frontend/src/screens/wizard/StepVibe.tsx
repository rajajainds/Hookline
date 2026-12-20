import { Link } from "react-router-dom";

import { useVibes } from "../../api/vibes";
import { Tile } from "../../components/Tile";
import { useWizardStore } from "../../store/useWizard";

export function StepVibe() {
  const languages = useWizardStore((s) => s.languages);
  const selected = useWizardStore((s) => s.vibes);
  const toggleVibe = useWizardStore((s) => s.toggleVibe);
  const setStep = useWizardStore((s) => s.setStep);

  const vibesQuery = useVibes(languages);
  const items = vibesQuery.data?.items ?? [];

  return (
    <section aria-labelledby="step-vibe-title" className="hl-wizard-step">
      <div className="hl-wizard-head">
        <h1 id="step-vibe-title" className="hl-title hl-title--poster">
          WHAT KIND?
        </h1>
        <p className="hl-subtitle">
          Pick one or more moods for {languages.length > 0 ? languages.join(" · ") : "the night"}.
        </p>
      </div>

      {vibesQuery.isError && (
        <div className="hl-alert" role="alert">
          <span>Could not load vibes.</span>
          <button
            type="button"
            className="hl-secondary-btn"
            onClick={() => void vibesQuery.refetch()}
          >
            Retry
          </button>
        </div>
      )}

      {vibesQuery.isLoading ? (
        <p className="hl-muted-text">Loading vibes...</p>
      ) : items.length === 0 ? (
        <div className="hl-empty">
          <p>No vibes matched the selected languages yet.</p>
          <Link to="/library" className="hl-secondary-btn">
            Browse Library
          </Link>
        </div>
      ) : (
        <div className="hl-vibe-section">
          {languages.length > 0 && (
            <p className="hl-eyebrow hl-vibe-group-label">{languages.join(" · ")}</p>
          )}
          <div className="hl-tile-grid hl-tile-grid--dense">
            {items.map((item) => (
              <Tile
                key={item.id}
                title={item.name}
                subtitle={`${item.song_count} ready`}
                isNew={!item.is_builtin}
                selected={selected.includes(item.name)}
                onClick={() => toggleVibe(item.name)}
              />
            ))}
          </div>
        </div>
      )}

      <div className="hl-wizard-float-cta">
        <button
          type="button"
          className="hl-primary-btn hl-btn--hero hl-fab-next"
          disabled={selected.length === 0}
          onClick={() => setStep(3)}
        >
          Next →
        </button>
      </div>
    </section>
  );
}
