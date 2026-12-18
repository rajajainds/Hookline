import { useState } from "react";
import { Link } from "react-router-dom";

import { Stage } from "./Stage";

interface IntroHeroProps {
  onStart: () => void;
}

type HeroVibe = "party" | "sufi" | "retro" | "romantic";

const HERO_VIBES: Array<{ id: HeroVibe; label: string }> = [
  { id: "party", label: "Party" },
  { id: "retro", label: "Retro" },
  { id: "sufi", label: "Sufi" },
  { id: "romantic", label: "Romantic" },
];

/**
 * Full-viewport HookLine poster intro (NUI-1) with ambient stage lighting
 * and subtle vibe mood shifts.
 */
export function IntroHero({ onStart }: IntroHeroProps) {
  const [heroVibe, setHeroVibe] = useState<HeroVibe>("party");

  const discoBackdrop = (
    <div className="hl-disco-layer" data-hero-vibe={heroVibe} aria-hidden="true">
      <div className="hl-disco-beam hl-disco-beam--left" />
      <div className="hl-disco-beam hl-disco-beam--right" />
      <div className="hl-disco-halo" />
    </div>
  );

  return (
    <Stage className="hl-intro-stage" backdrop={discoBackdrop}>
      <main className="hl-intro-main">
        <div className="hl-intro-center">
          <h1 className="hl-intro-wordmark">Hookline</h1>
          <p className="hl-intro-sub">The floor, locked in.</p>
          <p className="hl-intro-kicker">Hindi, Punjabi &amp; more — mixed straight at the hook.</p>
          <div className="hl-intro-actions">
            <button type="button" className="hl-primary-btn hl-btn--hero" onClick={onStart}>
              Start a set →
            </button>
          </div>
          <div className="hl-hero-vibe-switch" role="group" aria-label="Stage lighting vibe">
            {HERO_VIBES.map((v) => (
              <button
                key={v.id}
                type="button"
                className={
                  heroVibe === v.id ? "hl-vibe-dot-btn hl-vibe-dot-btn--active" : "hl-vibe-dot-btn"
                }
                aria-pressed={heroVibe === v.id}
                onClick={() => setHeroVibe(v.id)}
              >
                <span className={`hl-vibe-swatch hl-vibe-swatch--${v.id}`} aria-hidden="true" />
                <span>{v.label}</span>
              </button>
            ))}
          </div>
          <nav className="hl-intro-links" aria-label="Quick links">
            <Link to="/library" className="hl-ghost-btn">
              Library
            </Link>
            <Link to="/sets" className="hl-ghost-btn">
              My sets
            </Link>
          </nav>
        </div>
      </main>
    </Stage>
  );
}
