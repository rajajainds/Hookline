import { act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QueueSongItem } from "../api/types";
import { FAKE_PLAYER_STATES, FakeYTNamespace } from "../engine/fakeYT";
import { PlayerEngine, type MixSignal } from "../engine/PlayerEngine";
import { applyMixVarsToElement } from "../hooks/useMixVars";

function makeTrack(id: string, hookStart = 40, hookEnd = 52): QueueSongItem {
  return {
    id,
    youtube_id: `yt_${id}`,
    title: `Track ${id}`,
    artists: ["Artist"],
    hook_start_sec: hookStart,
    hook_end_sec: hookEnd,
    duration_sec: 200,
    energy: 2,
    vibes: ["Party"],
  };
}

describe("useMixVars & PlayerEngine.subscribeMix", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("maps mix signal endpoints and midpoint onto CSS vars (--mix, --out, --in, data-phase)", () => {
    const el = document.createElement("div");

    applyMixVarsToElement(el, { mix: 0, out: 1, inn: 0, phase: "idle" });
    expect(el.style.getPropertyValue("--mix")).toBe("0.0000");
    expect(el.style.getPropertyValue("--out")).toBe("1.0000");
    expect(el.style.getPropertyValue("--in")).toBe("0.0000");
    expect(el.style.getPropertyValue("--arc")).toBe("0.0000");
    expect(el.dataset.phase).toBe("idle");

    applyMixVarsToElement(el, { mix: 0.5, out: Math.SQRT1_2, inn: Math.SQRT1_2, phase: "mixing" });
    expect(Number(el.style.getPropertyValue("--out"))).toBeCloseTo(0.7071, 3);
    expect(Number(el.style.getPropertyValue("--in"))).toBeCloseTo(0.7071, 3);
    expect(Number(el.style.getPropertyValue("--arc"))).toBeCloseTo(1, 3);
    expect(Number(el.style.getPropertyValue("--ring-ease"))).toBeCloseTo(0.5, 3);
    expect(Number(el.style.getPropertyValue("--ring-bump"))).toBeCloseTo(0.16, 3);
    expect(el.dataset.phase).toBe("mixing");

    applyMixVarsToElement(el, { mix: 1, out: 0, inn: 1, phase: "mixing" });
    expect(el.style.getPropertyValue("--out")).toBe("0.0000");
    expect(el.style.getPropertyValue("--in")).toBe("1.0000");
    expect(el.style.getPropertyValue("--ring-ease")).toBe("1.0000");
    expect(el.style.getPropertyValue("--ring-bump")).toBe("0.0000");
    expect(el.style.getPropertyValue("--ring-emerge")).toBe("1.0000");
    expect(el.style.getPropertyValue("--cue-dot-fill-op")).toBe("1.0000");
    expect(el.style.getPropertyValue("--cue-status-idle-op")).toBe("0.0000");
    expect(el.style.getPropertyValue("--cue-status-live-op")).toBe("1.0000");
    expect(el.style.getPropertyValue("--cue-energy-op")).toBe("1.0000");
    expect(el.style.getPropertyValue("--ring-rear-from-cue")).toBe("1.0000");
    expect(el.style.getPropertyValue("--ring-rear-op")).toBe("0.5600");
    expect(el.style.getPropertyValue("--glow-a-op")).toBe("0.3500");
    expect(el.style.getPropertyValue("--glow-b-op")).toBe("1.0000");
  });

  it("streams equal-power mix values from PlayerEngine.subscribeMix without breaking deck swap", async () => {
    const fakeYT = new FakeYTNamespace();
    let nowMs = 0;
    const engine = new PlayerEngine({
      YT: fakeYT,
      deckAEl: document.createElement("div"),
      deckBEl: document.createElement("div"),
      clock: { now: () => nowMs },
      scheduler: {
        setInterval: (cb, ms) => window.setInterval(cb, ms),
        clearInterval: (id) => window.clearInterval(id),
      },
    });

    const signals: MixSignal[] = [];
    const unsubscribe = engine.subscribeMix((sig) => signals.push(sig));

    engine.start([makeTrack("t1", 40, 52), makeTrack("t2", 30, 45)], {
      crossfadeSec: 4,
      volume: 80,
    });

    // Flush microtasks so FakeYTPlayer onReady callbacks run and cue/load decks
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      fakeYT.players[0].triggerState(FAKE_PLAYER_STATES.PLAYING);
      fakeYT.players[1].triggerState(FAKE_PLAYER_STATES.CUED);
    });

    act(() => {
      engine.skip();
    });

    expect(signals.some((s) => s.phase === "mixing")).toBe(true);
    const firstMixing = signals.find((s) => s.phase === "mixing")!;
    expect(firstMixing.out).toBeCloseTo(1, 2);
    expect(firstMixing.inn).toBeCloseTo(0, 2);

    // Advance clock to half skip crossfade (400ms of 800ms)
    nowMs = 400;
    act(() => {
      vi.advanceTimersByTime(45);
    });
    const midMixing = signals[signals.length - 1];
    expect(midMixing.phase).toBe("mixing");
    expect(midMixing.out).toBeCloseTo(Math.SQRT1_2, 2);
    expect(midMixing.inn).toBeCloseTo(Math.SQRT1_2, 2);

    // Finish skip crossfade -> emits clean reset after swap (out=1, in=0, not mixing)
    nowMs = 900;
    act(() => {
      vi.advanceTimersByTime(45);
    });
    const finalSig = signals[signals.length - 1];
    expect(finalSig.phase).not.toBe("mixing");
    expect(finalSig.mix).toBe(0);
    expect(finalSig.out).toBe(1);
    expect(finalSig.inn).toBe(0);
    expect(engine.getSnapshot().activeDeck).toBe("B");

    unsubscribe();
    engine.stop();
  });
});
