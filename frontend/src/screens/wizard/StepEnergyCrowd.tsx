import type { CrowdSize, EnergyMode } from "../../api/types";
import { Chip } from "../../components/Chip";
import { Tile } from "../../components/Tile";
import { useWizardStore } from "../../store/useWizard";

const ENERGY_OPTIONS: Array<{ value: EnergyMode; title: string; subtitle: string }> = [
  { value: "warming_up", title: "Warming up", subtitle: "Low to high energy arc" },
  { value: "peak", title: "Peak", subtitle: "High-energy floor fillers first" },
  { value: "only_bangers", title: "Only bangers", subtitle: "Level 3 bangers right up front" },
];

const CROWD_OPTIONS: Array<{ value: CrowdSize; title: string; subtitle: string }> = [
  { value: "small", title: "Small", subtitle: "Intimate listening" },
  { value: "medium", title: "Medium", subtitle: "Living room party" },
  { value: "20+", title: "20+", subtitle: "Full house" },
];

export function StepEnergyCrowd() {
  const energy = useWizardStore((s) => s.energy);
  const crowd = useWizardStore((s) => s.crowd);
  const setEnergy = useWizardStore((s) => s.setEnergy);
  const setCrowd = useWizardStore((s) => s.setCrowd);
  const setStep = useWizardStore((s) => s.setStep);

  return (
    <section aria-labelledby="step-energy-title" className="hl-wizard-step">
      <div className="hl-wizard-head">
        <h1 id="step-energy-title" className="hl-title hl-title--poster">
          ENERGY & CROWD
        </h1>
        <p className="hl-subtitle">Set the pacing for Tonight&apos;s set.</p>
      </div>

      <div className="hl-field" style={{ marginBottom: "var(--s5)" }}>
        <span>Energy</span>
        <div className="hl-tile-grid hl-tile-grid--dense" style={{ marginBottom: 0 }}>
          {ENERGY_OPTIONS.map((opt) => (
            <Tile
              key={opt.value}
              title={opt.title}
              subtitle={opt.subtitle}
              selected={energy === opt.value}
              onClick={() => setEnergy(opt.value)}
            />
          ))}
        </div>
      </div>

      <div className="hl-field" style={{ marginBottom: "var(--s6)" }}>
        <span>Crowd size</span>
        <div className="hl-chip-group" style={{ marginBottom: 0 }}>
          {CROWD_OPTIONS.map((opt) => (
            <Chip
              key={opt.value}
              label={`${opt.title} · ${opt.subtitle}`}
              selected={crowd === opt.value}
              onClick={() => setCrowd(opt.value)}
            />
          ))}
        </div>
      </div>

      <div className="hl-wizard-float-cta">
        <button
          type="button"
          className="hl-primary-btn hl-btn--hero hl-fab-next"
          onClick={() => setStep(5)}
        >
          Build set →
        </button>
      </div>
    </section>
  );
}
