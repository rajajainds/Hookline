import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";

import { useAuthMe } from "../api/auth";
import { IconButton } from "../components/IconButton";
import { IconX } from "../components/Icons";
import { IntroHero } from "../components/IntroHero";
import { Stage } from "../components/Stage";
import { loadYouTubeIframeAPI } from "../engine/ytLoader";
import { useWizardStore } from "../store/useWizard";
import { StepArtists } from "./wizard/StepArtists";
import { StepEnergyCrowd } from "./wizard/StepEnergyCrowd";
import { StepLanguage } from "./wizard/StepLanguage";
import { StepVibe } from "./wizard/StepVibe";
import { TonightsSet } from "./wizard/TonightsSet";

const ENERGY_LABELS = {
  warming_up: "Warming up",
  peak: "Peak",
  only_bangers: "Only bangers",
} as const;

export function Wizard() {
  const step = useWizardStore((s) => s.step);
  const languages = useWizardStore((s) => s.languages);
  const vibes = useWizardStore((s) => s.vibes);
  const artists = useWizardStore((s) => s.artists);
  const energy = useWizardStore((s) => s.energy);
  const crowd = useWizardStore((s) => s.crowd);
  const setStep = useWizardStore((s) => s.setStep);

  const authMe = useAuthMe();
  const user = authMe.data?.user ?? null;

  const prevStepRef = useRef(step);
  const isGoingBack = step < prevStepRef.current;
  useEffect(() => {
    if (prevStepRef.current !== step) {
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
    prevStepRef.current = step;
    if (step >= 1) {
      void loadYouTubeIframeAPI().catch(() => undefined);
    }
  }, [step]);

  if (step === 0) {
    return <IntroHero onStart={() => setStep(1)} />;
  }

  const summaryChips: string[] = [
    ...languages,
    ...vibes,
    ...artists,
    ...(step >= 4 ? [ENERGY_LABELS[energy], crowd] : []),
  ];

  return (
    <Stage>
      <div className="hl-wizard-shell">
        <header className="hl-wizard-topbar">
          <Link to="/" className="hl-brand" onClick={() => setStep(0)}>
            Hookline
          </Link>
          <div className="hl-wizard-top-right">
            <Link to="/library" className="hl-nav-link">
              Library
            </Link>
            <Link to="/sets" className="hl-nav-link">
              {user ? (
                <span className="hl-user-badge-dot" aria-hidden="true">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
              ) : null}
              <span>My sets</span>
            </Link>
            <span className="hl-step-counter hl-mono">{step} / 5</span>
            <IconButton label="Close wizard" onClick={() => setStep(0)}>
              <IconX size={16} />
            </IconButton>
          </div>
        </header>

        <main className="hl-wizard-main">
          {step > 1 && (
            <div className="hl-wizard-back-row">
              <button
                type="button"
                className="hl-ghost-btn hl-back-link"
                onClick={() => setStep((step - 1) as 0 | 1 | 2 | 3 | 4 | 5)}
              >
                ← Back
              </button>
              {step < 5 && summaryChips.length > 0 && (
                <div className="hl-summary-inline" aria-label="Selected set choices">
                  {summaryChips.map((chip) => (
                    <span key={chip} className="hl-badge">
                      {chip}
                    </span>
                  ))}
                  <button type="button" className="hl-ghost-btn" onClick={() => setStep(1)}>
                    Change
                  </button>
                </div>
              )}
            </div>
          )}

          <div
            key={step}
            className={isGoingBack ? "hl-step-enter hl-step-enter--back" : "hl-step-enter"}
          >
            {step === 1 && <StepLanguage />}
            {step === 2 && <StepVibe />}
            {step === 3 && <StepArtists />}
            {step === 4 && <StepEnergyCrowd />}
            {step === 5 && <TonightsSet />}
          </div>
        </main>
      </div>
    </Stage>
  );
}
