import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import type { DeckKey, MixPhase, MixSignal, PlayerEngine } from "../engine/PlayerEngine";

export function applyMixVarsToElement(
  el: HTMLElement,
  signal: MixSignal,
  activeDeck: DeckKey = "A",
): void {
  const m = Math.max(0, Math.min(1, signal.mix));
  // Preserve exact midpoint at m = 0.5, then settle orbital motion to exact final
  // coordinates by m = 0.90 so CSS transitions finish before completeCrossfade().
  const orbitM = m <= 0.5 ? m : Math.min(1, 0.5 + ((m - 0.5) / 0.4) * 0.5);
  const theta = orbitM * Math.PI;
  const arc = Math.sin(theta);
  const ringEase = (1 - Math.cos(theta)) / 2;
  const ringGrowth = 1 - Math.pow(1 - orbitM, 1.75);
  const ringBump = 0.16 * arc;
  const ringInOp = 0.56 + 0.44 * Math.min(1, orbitM * 1.8);
  const ringBackProg = Math.min(1, orbitM / 0.52);
  const ringBackOp = Math.max(0, 1 - orbitM / 0.5);
  const emergeRaw = Math.max(0, Math.min(1, (orbitM - 0.44) / 0.56));
  const ringEmerge = 1 - Math.pow(1 - emergeRaw, 1.6);

  // Continuous rear-arc barycentric scale/opacity across orbitM = 0 -> 0.50 -> 1.00
  let rearFromOne = 1;
  let rearFromMid = 0;
  let rearFromCue = 0;
  let rearOp = 1;
  if (orbitM <= 0.5) {
    const u = Math.min(1, orbitM / 0.5);
    rearFromOne = 1 - u;
    rearFromMid = u;
    rearFromCue = 0;
    rearOp = Math.max(0, 1 - orbitM / 0.46);
  } else {
    const t = Math.max(0, Math.min(1, (orbitM - 0.5) / 0.5));
    const v = 1 - Math.pow(1 - t, 1.6);
    rearFromOne = 0;
    rearFromMid = 1 - v;
    rearFromCue = v;
    rearOp = v * 0.56;
  }

  // Smooth pre-landing badge & dot morph (completes by m ~ 0.84 before landing at Spotlight)
  const cueDotFillOp = Math.max(0, Math.min(1, (m - 0.16) / 0.42));
  const cueStatusIdleOp = Math.max(0, Math.min(1, 1 - (m - 0.12) / 0.28));
  const cueStatusLiveOp = Math.max(0, Math.min(1, (m - 0.28) / 0.34));
  const cueEnergyOp = Math.max(0, Math.min(1, (m - 0.52) / 0.32));

  // Continuous room glow crossfade anchored to physical Deck A / B rather than transient role
  const glowAOp = activeDeck === "A" ? 1 - m * 0.65 : 0.35 + m * 0.65;
  const glowBOp = activeDeck === "B" ? 1 - m * 0.65 : 0.35 + m * 0.65;

  el.style.setProperty("--mix", signal.mix.toFixed(4));
  el.style.setProperty("--out", signal.out.toFixed(4));
  el.style.setProperty("--in", signal.inn.toFixed(4));
  el.style.setProperty("--arc", arc.toFixed(4));
  el.style.setProperty("--ring-ease", ringEase.toFixed(4));
  el.style.setProperty("--ring-arc", arc.toFixed(4));
  el.style.setProperty("--ring-growth", ringGrowth.toFixed(4));
  el.style.setProperty("--ring-bump", ringBump.toFixed(4));
  el.style.setProperty("--ring-in-op", ringInOp.toFixed(4));
  el.style.setProperty("--ring-back-prog", ringBackProg.toFixed(4));
  el.style.setProperty("--ring-back-op", ringBackOp.toFixed(4));
  el.style.setProperty("--ring-emerge", ringEmerge.toFixed(4));
  el.style.setProperty("--ring-rear-from-one", rearFromOne.toFixed(4));
  el.style.setProperty("--ring-rear-from-mid", rearFromMid.toFixed(4));
  el.style.setProperty("--ring-rear-from-cue", rearFromCue.toFixed(4));
  el.style.setProperty("--ring-rear-op", rearOp.toFixed(4));
  el.style.setProperty("--cue-dot-fill-op", cueDotFillOp.toFixed(4));
  el.style.setProperty("--cue-status-idle-op", cueStatusIdleOp.toFixed(4));
  el.style.setProperty("--cue-status-live-op", cueStatusLiveOp.toFixed(4));
  el.style.setProperty("--cue-energy-op", cueEnergyOp.toFixed(4));
  el.style.setProperty("--glow-a-op", glowAOp.toFixed(4));
  el.style.setProperty("--glow-b-op", glowBOp.toFixed(4));
  el.dataset.phase = signal.phase;
}

/**
 * Streams mix progress directly onto the Live stage root element at 60fps without
 * triggering per-tick React renders, synchronizing end-of-mix reset atomically inside
 * useLayoutEffect so Deck A <-> Deck B swaps never paint a 1-frame mismatch.
 */
export function useMixVars(
  engine: PlayerEngine | null,
  rootRef: RefObject<HTMLElement>,
  activeDeck: DeckKey = "A",
  trackKey?: unknown,
): { phase: MixPhase; rearSwapped: boolean } {
  const [phase, setPhase] = useState<MixPhase>("idle");
  const [rearSwapped, setRearSwapped] = useState(false);

  const activeDeckRef = useRef<DeckKey>(activeDeck);
  const lastSignalRef = useRef<MixSignal>({ mix: 0, out: 1, inn: 0, phase: "idle" });
  activeDeckRef.current = activeDeck;

  useEffect(() => {
    const targetEl = rootRef.current;
    if (!engine) {
      const idleSignal: MixSignal = { mix: 0, out: 1, inn: 0, phase: "idle" };
      lastSignalRef.current = idleSignal;
      if (targetEl) {
        applyMixVarsToElement(targetEl, idleSignal, activeDeckRef.current);
      }
      setPhase("idle");
      setRearSwapped(false);
      return;
    }

    return engine.subscribeMix((signal) => {
      lastSignalRef.current = signal;
      const el = rootRef.current;
      if (el) {
        // Defer applying idle reset out of mixing until React commits activeDeck swap cleanly
        const leavingMix = el.dataset.phase === "mixing" && signal.phase !== "mixing";
        if (!leavingMix) {
          applyMixVarsToElement(el, signal, activeDeckRef.current);
        }
      }
      setPhase((prev) => (prev === signal.phase ? prev : signal.phase));
      const nextRearSwapped = signal.phase === "mixing" && signal.mix >= 0.5;
      setRearSwapped((prev) => (prev === nextRearSwapped ? prev : nextRearSwapped));
    });
  }, [engine, rootRef]);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    applyMixVarsToElement(el, lastSignalRef.current, activeDeck);
  }, [activeDeck, trackKey, phase, rootRef]);

  return { phase, rearSwapped };
}
