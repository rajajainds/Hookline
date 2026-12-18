import { forwardRef, type ReactNode } from "react";

interface StageProps {
  children: ReactNode;
  backdrop?: ReactNode;
  className?: string;
  liveDeck?: "a" | "b";
  phase?: "idle" | "prefetch" | "mixing" | "holding";
}

/**
 * Three-layer Afterglow backdrop sitting at z-index: -1 behind selectable UI:
 * 1. Void gradient wash
 * 2. Flare (top-left) and Wave (bottom-right) radial glows driven by --out / --in
 * 3. Subtle 2.5% monochrome grain overlay (+ optional hero lighting backdrop)
 */
export const Stage = forwardRef<HTMLDivElement, StageProps>(function Stage(
  { children, backdrop, className = "", liveDeck, phase },
  ref,
) {
  return (
    <div
      ref={ref}
      className={`hl-stage ${className}`.trim()}
      data-live-deck={liveDeck}
      data-phase={phase}
    >
      <div className="hl-stage-wash" aria-hidden="true" />
      <div className="hl-stage-glows" aria-hidden="true">
        <div className="hl-stage-glow hl-stage-glow--a" />
        <div className="hl-stage-glow hl-stage-glow--b" />
      </div>
      <div className="hl-stage-grain" aria-hidden="true" />
      {backdrop}
      <div className="hl-stage-content">{children}</div>
    </div>
  );
});
