import { Link } from "react-router-dom";

import { useLanguages } from "../../api/vibes";
import { Tile } from "../../components/Tile";
import { useWizardStore } from "../../store/useWizard";

export function StepLanguage() {
  const languagesQuery = useLanguages();
  const selected = useWizardStore((s) => s.languages);
  const toggleLanguage = useWizardStore((s) => s.toggleLanguage);
  const setStep = useWizardStore((s) => s.setStep);

  const items = languagesQuery.data?.items ?? [];

  return (
    <section aria-labelledby="step-language-title" className="hl-wizard-step">
      <div className="hl-wizard-head">
        <h1 id="step-language-title" className="hl-title hl-title--poster">
          WHAT ARE WE PLAYING?
        </h1>
        <p className="hl-subtitle">Pick every language the room wants.</p>
      </div>

      {languagesQuery.isError && (
        <div className="hl-alert" role="alert">
          <span>Could not load languages.</span>
          <button
            type="button"
            className="hl-secondary-btn"
            onClick={() => void languagesQuery.refetch()}
          >
            Retry
          </button>
        </div>
      )}

      {languagesQuery.isLoading ? (
        <p className="hl-muted-text">Loading languages...</p>
      ) : items.length === 0 ? (
        <div className="hl-empty">
          <p>Your library has no playable songs yet.</p>
          <Link to="/library" className="hl-secondary-btn">
            Add songs in Library
          </Link>
        </div>
      ) : (
        <div className="hl-tile-grid hl-tile-grid--wide">
          {items.map((item) => (
            <Tile
              key={item.language}
              title={item.language}
              subtitle={`${item.song_count} songs ready`}
              selected={selected.includes(item.language)}
              onClick={() => toggleLanguage(item.language)}
            />
          ))}
        </div>
      )}

      <div className="hl-wizard-float-cta">
        <button
          type="button"
          className="hl-primary-btn hl-btn--hero hl-fab-next"
          disabled={selected.length === 0}
          onClick={() => setStep(2)}
        >
          Next →
        </button>
      </div>
    </section>
  );
}
