import { describe, expect, it } from "vitest";

import {
  agentCountdown,
  agentError,
  agentHookMoved,
  agentHookOut,
  agentNextNotReady,
  agentOpening,
  agentPlayFull,
  agentPlayNext,
  agentSetFinished,
  agentSkip,
  energySuffix,
} from "../engine/agentLines";

describe("Appendix C agent line builders", () => {
  it("formats all Appendix C messages and energy suffixes", () => {
    expect(energySuffix(2, 1)).toBe("bringing it down");
    expect(energySuffix(2, 3)).toBe("lifting it");
    expect(energySuffix(2, 2)).toBe("holding the energy");

    expect(agentOpening("Song A", 45)).toBe("Opening with Song A at 0:45");
    expect(agentHookOut(100, 2, 3)).toBe("Cutting at 1:40, lifting it");
    expect(agentCountdown("Song B", 3)).toBe("Mixing into Song B in 3");
    expect(agentSkip("Song A", "Song B")).toBe("Skipped Song A, bringing in Song B");
    expect(agentPlayNext("Song C")).toBe("Your pick: Song C plays next");
    expect(agentPlayFull("Song A")).toBe("Letting Song A play all the way through");
    expect(agentHookMoved(50, 110)).toBe("Saved your hook: 0:50 to 1:50");
    expect(agentNextNotReady()).toBe(
      "Next track is still loading, riding this one a little longer",
    );
    expect(agentError("Bad Video")).toBe(
      "Bad Video won't play here (YouTube blocked it). Skipping it",
    );
    expect(agentSetFinished()).toBe("That was the set");
  });
});
