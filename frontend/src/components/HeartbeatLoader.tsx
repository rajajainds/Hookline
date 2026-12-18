import { useId } from "react";

interface HeartbeatLoaderProps {
  title?: string;
  subtitle?: string;
  testId?: string;
}

/**
 * Full-screen Afterglow loading poster modeled after IntroHero:
 * giant HOOKLINE wordmark + continuous left-to-right ECG heartbeat wave
 * colored with the Hookline timeline palette (Flare -> Sun -> Wave).
 */
export function HeartbeatLoader({
  title,
  subtitle = "Cueing first hook...",
  testId = "heartbeat-loading-screen",
}: HeartbeatLoaderProps) {
  const gradId = `hl-ecg-grad-${useId().replace(/:/g, "")}`;

  return (
    <div className="hl-loader-screen" data-testid={testId} role="status" aria-live="polite">
      <div className="hl-loader-backdrop" aria-hidden="true">
        <div className="hl-stage-wash" />
        <div className="hl-stage-glows">
          <div className="hl-stage-glow hl-stage-glow--a" />
          <div className="hl-stage-glow hl-stage-glow--b" />
        </div>
        <div className="hl-stage-grain" />
      </div>

      <div className="hl-loader-center">
        <span className="hl-loader-eyebrow">Locking the floor</span>
        <h2 className="hl-intro-wordmark hl-loader-wordmark">Hookline</h2>

        <div className="hl-ecg-wrap" aria-hidden="true">
          <svg className="hl-ecg-svg" viewBox="0 0 800 120" fill="none" preserveAspectRatio="none">
            <defs>
              <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="var(--flare)" />
                <stop offset="52%" stopColor="var(--sun)" />
                <stop offset="100%" stopColor="var(--wave)" />
              </linearGradient>
            </defs>

            {/* Subtle static ECG baseline rail */}
            <path
              className="hl-ecg-base"
              d="M 0 68 L 120 68 L 145 68 L 160 54 L 172 68 L 195 68 L 208 82 L 224 16 L 240 104 L 256 58 L 270 68 L 360 68 L 385 68 L 400 50 L 414 68 L 436 68 L 450 84 L 466 12 L 484 106 L 500 56 L 516 68 L 610 68 L 635 68 L 648 54 L 660 68 L 682 68 L 696 80 L 710 24 L 726 98 L 740 58 L 754 68 L 800 68"
            />

            {/* Soft glowing aura trail */}
            <path
              className="hl-ecg-glow"
              stroke={`url(#${gradId})`}
              d="M 0 68 L 120 68 L 145 68 L 160 54 L 172 68 L 195 68 L 208 82 L 224 16 L 240 104 L 256 58 L 270 68 L 360 68 L 385 68 L 400 50 L 414 68 L 436 68 L 450 84 L 466 12 L 484 106 L 500 56 L 516 68 L 610 68 L 635 68 L 648 54 L 660 68 L 682 68 L 696 80 L 710 24 L 726 98 L 740 58 L 754 68 L 800 68"
            />

            {/* Crisp sweeping ECG pulse traveling left -> right */}
            <path
              className="hl-ecg-trace"
              stroke={`url(#${gradId})`}
              d="M 0 68 L 120 68 L 145 68 L 160 54 L 172 68 L 195 68 L 208 82 L 224 16 L 240 104 L 256 58 L 270 68 L 360 68 L 385 68 L 400 50 L 414 68 L 436 68 L 450 84 L 466 12 L 484 106 L 500 56 L 516 68 L 610 68 L 635 68 L 648 54 L 660 68 L 682 68 L 696 80 L 710 24 L 726 98 L 740 58 L 754 68 L 800 68"
            />
          </svg>
        </div>

        {title && <p className="hl-loader-track">{title}</p>}
        <p className="hl-loader-sub">{subtitle}</p>
      </div>
    </div>
  );
}
