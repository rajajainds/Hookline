import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QueueSongItem } from "../api/types";
import { FAKE_PLAYER_STATES, FakeYTNamespace } from "../engine/fakeYT";
import { PlayerEngine, type EngineEventRecord } from "../engine/PlayerEngine";
import type { YTNamespaceLike, YTPlayerLike, YTPlayerOptions } from "../engine/ytLoader";

function makeSong(idx: number, overrides: Partial<QueueSongItem> = {}): QueueSongItem {
  return {
    id: `song-${idx}`,
    youtube_id: `yt00000000${idx}`,
    title: `Track ${idx}`,
    artists: [`Artist ${idx}`],
    hook_start_sec: 40,
    hook_end_sec: 100,
    duration_sec: 200,
    energy: 2,
    vibes: ["Party"],
    ...overrides,
  };
}

describe("PlayerEngine", () => {
  let fakeYT: FakeYTNamespace;
  let nowMs: number;
  let events: EngineEventRecord[];
  let blockedIds: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    nowMs = 0;
    fakeYT = new FakeYTNamespace();
    events = [];
    blockedIds = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function createEngine() {
    return new PlayerEngine({
      YT: fakeYT,
      deckAEl: "deck-a",
      deckBEl: "deck-b",
      clock: { now: () => nowMs },
      scheduler: {
        setInterval: (fn, ms) => window.setInterval(fn, ms),
        clearInterval: (id) => window.clearInterval(id),
      },
      onEvent: (rec) => events.push(rec),
      onSongBlocked: (songId) => blockedIds.push(songId),
    });
  }

  function advanceEngine(ms: number, playingDeck?: { advance: (sec: number) => void }) {
    const step = 40;
    for (let elapsed = 0; elapsed < ms; elapsed += step) {
      nowMs += step;
      if (playingDeck) {
        playingDeck.advance(step / 1000);
      }
      vi.advanceTimersByTime(step);
    }
  }

  it("opens on Deck A at hook_start, prefetches at <30s to OUT, crossfades with cos/sin, and swaps", () => {
    const engine = createEngine();
    const q = [makeSong(1, { energy: 2 }), makeSong(2, { energy: 3 }), makeSong(3, { energy: 1 })];

    engine.start(q, { crossfadeSec: 6, volume: 100 });
    const [deckA, deckB] = fakeYT.players;
    expect(deckA.videoId).toBe("yt000000001");
    expect(deckA.currentTime).toBe(40);
    expect(engine.getSnapshot().state).toBe("playing");
    expect(engine.getSnapshot().agentLine).toBe("Opening with Track 1 at 0:40");

    // Early prefetch: right after start + deckB ready, song 2 is already preloaded at volume 0 and paused
    advanceEngine(250);
    expect(deckB.videoId).toBe("yt000000002");
    expect(deckB.volume).toBe(0);
    expect(deckB.state).toBe(FAKE_PLAYER_STATES.PAUSED);

    // Countdown line at half-crossfade + 3s (100 - 3 - 3 = 94s for 6s centered crossfade)
    deckA.setCurrentTime(94);
    advanceEngine(250);
    expect(engine.getSnapshot().agentLine).toBe("Mixing into Track 2 in 3");

    // Trigger centered crossfade 3s before OUT (97s -> mixes 97s..103s; Deck B starts 3s before hook IN at 37s)
    deckA.setCurrentTime(97);
    advanceEngine(250);
    expect(engine.getSnapshot().state).toBe("mixing");
    expect(engine.getSnapshot().agentLine).toBe("Cutting at 1:40, lifting it");
    expect(deckB.currentTime).toBe(37);

    // Sample every 80ms fade step across the middle of the 6s fade and verify cos/sin within 1%
    const fadeStartAt = nowMs - (nowMs % 250); // onTick fired on the 250ms boundary
    for (let k = 0; k < 36; k += 1) {
      advanceEngine(80, deckA);
      const elapsed = nowMs - fadeStartAt;
      const p = Math.min(1, elapsed / 6000);
      const expectedOut = Math.round(100 * Math.cos((p * Math.PI) / 2));
      const expectedIn = Math.round(100 * Math.sin((p * Math.PI) / 2));
      expect(Math.abs(deckA.volume - expectedOut)).toBeLessThanOrEqual(2);
      expect(Math.abs(deckB.volume - expectedIn)).toBeLessThanOrEqual(2);
    }

    // Also test exact equal-power sum of squares at midpoint (~100^2)
    expect(Math.abs(Math.hypot(deckA.volume, deckB.volume) - 100)).toBeLessThanOrEqual(2);

    // Complete remaining ~3300ms of fade
    advanceEngine(3400, deckA);
    const snap = engine.getSnapshot();
    expect(snap.state).toBe("playing");
    expect(snap.activeDeck).toBe("B");
    expect(snap.track?.id).toBe("song-2");
    expect(snap.played).toContain("song-1");
    expect(deckA.state).toBe(FAKE_PLAYER_STATES.PAUSED);
    expect(deckB.volume).toBe(100);
    engine.stop();
  });

  it("supports pause, resume, setMasterVolume, setCrossfadeSec, and appendQueue", () => {
    const engine = createEngine();
    engine.start([makeSong(1)], { crossfadeSec: 6, volume: 80 });
    const [deckA] = fakeYT.players;
    expect(deckA.volume).toBe(80);

    engine.setMasterVolume(50);
    expect(deckA.volume).toBe(50);
    engine.setCrossfadeSec(4);

    engine.pause();
    expect(engine.getSnapshot().paused).toBe(true);
    expect(deckA.state).toBe(FAKE_PLAYER_STATES.PAUSED);

    engine.resume();
    expect(engine.getSnapshot().paused).toBe(false);
    expect(deckA.state).toBe(FAKE_PLAYER_STATES.PLAYING);

    engine.appendQueue([makeSong(1), makeSong(2)]);
    expect(engine.getSnapshot().queue).toHaveLength(2);
    expect(engine.getSnapshot().next?.id).toBe("song-2");
    engine.stop();
  });

  it("enters holding when next deck is not ready at fade time and recovers when ready", () => {
    const engine = createEngine();
    const q = [makeSong(1), makeSong(2)];

    engine.start(q, { crossfadeSec: 6, volume: 90 });
    const [deckA, deckB] = fakeYT.players;
    deckB.autoEmitOnLoad = false;

    // Prefetch fires at 72s, Deck B has not reported PLAYING yet
    deckA.setCurrentTime(72);
    advanceEngine(250);
    expect(deckB.videoId).toBe("yt000000002");

    // Reach centered fade time (OUT - 3s = 97s) while Deck B is still loading
    deckA.setCurrentTime(97);
    advanceEngine(250);
    expect(engine.getSnapshot().state).toBe("holding");
    expect(engine.getSnapshot().agentLine).toBe(
      "Next track is still loading, riding this one a little longer",
    );

    // Deck B finishes loading -> pauses for cue then starts crossfade
    deckB.triggerState(FAKE_PLAYER_STATES.PLAYING);
    advanceEngine(250);
    expect(engine.getSnapshot().state).toBe("mixing");
    engine.stop();
  });

  it("skip fades over 1.5s and records skipped song", () => {
    const engine = createEngine();
    const q = [makeSong(1), makeSong(2)];
    engine.start(q, { crossfadeSec: 6, volume: 100 });
    const [deckA, deckB] = fakeYT.players;

    engine.skip();
    expect(engine.getSnapshot().state).toBe("mixing");
    expect(engine.getSnapshot().agentLine).toBe("Skipped Track 1, bringing in Track 2");
    expect(engine.getSnapshot().skipped).toContain("song-1");

    advanceEngine(1600, deckA);
    expect(engine.getSnapshot().state).toBe("playing");
    expect(engine.getSnapshot().track?.id).toBe("song-2");
    expect(deckB.volume).toBe(100);
    engine.stop();
  });

  it("play full ignores hook_end_sec, mixes at duration - 0.7, and resets on next song", () => {
    const engine = createEngine();
    const q = [
      makeSong(1, { duration_sec: 150, hook_start_sec: 30, hook_end_sec: 80 }),
      makeSong(2, { duration_sec: 180, hook_start_sec: 40, hook_end_sec: 90 }),
    ];
    engine.start(q, { crossfadeSec: 6, volume: 90 });
    const [deckA] = fakeYT.players;
    deckA.setDuration(150);

    engine.togglePlayFull();
    expect(engine.getSnapshot().playFull).toBe(true);
    expect(engine.getSnapshot().agentLine).toBe("Letting Track 1 play all the way through");

    // Passing hook_end_sec (80) does NOT fade when playFull is true
    deckA.setCurrentTime(85);
    advanceEngine(250);
    expect(engine.getSnapshot().state).toBe("playing");

    // Prefetch triggers within 30s of 149.3 (e.g. 125s), fade triggers at 149.3 - 6 = 143.3s
    deckA.setCurrentTime(125);
    advanceEngine(250);
    deckA.setCurrentTime(143.5);
    advanceEngine(250);
    expect(engine.getSnapshot().state).toBe("mixing");

    advanceEngine(6200, deckA);
    expect(engine.getSnapshot().track?.id).toBe("song-2");
    expect(engine.getSnapshot().playFull).toBe(false);
    engine.stop();
  });

  it("handles errors on current and next decks without stopping the set", () => {
    const engine = createEngine();
    const q = [makeSong(1), makeSong(2), makeSong(3)];
    engine.start(q, { crossfadeSec: 6, volume: 90 });
    const [deckA, deckB] = fakeYT.players;

    // Error on current deck A skips song 1 -> moves to song 2 on Deck A
    deckA.triggerError(150);
    expect(blockedIds).toContain("song-1");
    expect(engine.getSnapshot().skipped).toContain("song-1");
    expect(engine.getSnapshot().track?.id).toBe("song-2");
    expect(engine.getSnapshot().agentLine).toBe(
      "Track 2".replace("2", "1") + " won't play here (YouTube blocked it). Skipping it",
    );

    // Prefetch song 3 into Deck B, then trigger error on Deck B -> drops song 3 -> set has no next
    deckA.setCurrentTime(75);
    advanceEngine(250);
    expect(deckB.videoId).toBe("yt000000003");
    deckB.triggerError(101);
    expect(blockedIds).toContain("song-3");
    expect(engine.getSnapshot().next).toBeNull();
    engine.stop();
  });

  it("supports insertNext, removeNext, setHook, and ends cleanly when queue finishes", () => {
    const engine = createEngine();
    const q = [makeSong(1), makeSong(2), makeSong(3)];
    const pick = makeSong(9, { title: "Your Pick" });
    engine.start(q, { crossfadeSec: 4, volume: 90 });
    const [deckA, deckB] = fakeYT.players;

    // Prefetch song 2 at 75s
    deckA.setCurrentTime(75);
    advanceEngine(250);
    expect(deckB.videoId).toBe("yt000000002");

    // insertNext replaces prefetched next with pick
    engine.insertNext(pick);
    expect(engine.getSnapshot().next?.id).toBe("song-9");
    expect(engine.getSnapshot().agentLine).toBe("Your pick: Your Pick plays next");
    expect(deckB.videoId).toBe("yt000000009");

    // removeNext drops pick and re-prefetches song 2
    engine.removeNext();
    expect(engine.getSnapshot().next?.id).toBe("song-2");
    expect(deckB.videoId).toBe("yt000000002");

    // setHook updates in-memory track, seeks live deck, and returns payload
    const hookResult = engine.setHook(50, 110, "drag");
    expect(hookResult).toEqual({
      songId: "song-1",
      startSec: 50,
      endSec: 110,
      kind: "drag",
    });
    expect(deckA.currentTime).toBe(50);
    expect(engine.getSnapshot().track?.hook_end_sec).toBe(110);
    expect(engine.getSnapshot().agentLine).toBe("Saved your hook: 0:50 to 1:50");

    // Skip to end through remaining tracks
    engine.skip(); // skips 1 -> 2
    advanceEngine(1600, deckA);
    engine.skip(); // skips 2 -> 3
    advanceEngine(1600, deckB);
    engine.skip(); // skips last track 3 -> ended
    expect(engine.getSnapshot().state).toBe("ended");
    expect(engine.getSnapshot().agentLine).toBe("That was the set");
    expect(events.some((e) => e.event === "remove")).toBe(true);
  });

  it("falls back to active deck when next deck stalls in holding, and skips if it errors", () => {
    const engine = createEngine();
    const q = [makeSong(1), makeSong(2), makeSong(3)];
    engine.start(q, { crossfadeSec: 6, volume: 90 });
    const [deckA, deckB] = fakeYT.players;

    // Simulate song 2 stalling in background Deck B
    deckB.autoEmitOnLoad = false;
    advanceEngine(250);
    expect(deckB.videoId).toBe("yt000000002");

    // User presses skip -> enters holding -> falls back to active Deck A after 2.5s and plays song 2
    engine.skip();
    expect(engine.getSnapshot().state).toBe("holding");

    advanceEngine(2800, deckA);
    expect(engine.getSnapshot().skipped).toContain("song-1");
    expect(engine.getSnapshot().state).toBe("playing");
    expect(engine.getSnapshot().track?.id).toBe("song-2");
    expect(deckA.videoId).toBe("yt000000002");

    // If song 2 then triggers a real YouTube block error on active Deck A, it blocks and plays song 3
    deckA.triggerError(150);
    expect(blockedIds).toContain("song-2");
    expect(engine.getSnapshot().track?.id).toBe("song-3");
    engine.stop();
  });

  it("treats CUED state on idle deck as ready for immediate skip without timeout errors", () => {
    const engine = createEngine();
    const q = [makeSong(1), makeSong(2)];
    engine.start(q, { crossfadeSec: 4, volume: 90 });
    const [deckA, deckB] = fakeYT.players;

    deckB.autoEmitOnLoad = false;
    advanceEngine(250);
    expect(deckB.videoId).toBe("yt000000002");

    // Simulate Chrome blocking un-gestured autoplay and cueing the track instead
    deckB.triggerState(FAKE_PLAYER_STATES.CUED);
    advanceEngine(10000, deckA); // Must NOT drop song-2 during playback
    expect(engine.getSnapshot().next?.id).toBe("song-2");

    // Skip immediately transitions using the cued deck
    engine.skip();
    expect(engine.getSnapshot().state).toBe("mixing");
    advanceEngine(1600, deckA);
    expect(engine.getSnapshot().track?.id).toBe("song-2");
    engine.stop();
  });

  it("unpauses when skip is called while paused and advances to next track", () => {
    const engine = createEngine();
    const q = [makeSong(1), makeSong(2)];
    engine.start(q, { crossfadeSec: 4, volume: 90 });
    const [deckA] = fakeYT.players;

    advanceEngine(250);
    engine.pause();
    expect(engine.getSnapshot().paused).toBe(true);

    engine.skip();
    expect(engine.getSnapshot().paused).toBe(false);
    expect(engine.getSnapshot().state).toBe("mixing");

    advanceEngine(1600, deckA);
    expect(engine.getSnapshot().state).toBe("playing");
    expect(engine.getSnapshot().track?.id).toBe("song-2");
    engine.stop();
  });

  it("seeks to any timestamp and keeps playing when seeking past the hook window", () => {
    const engine = createEngine();
    const q = [
      makeSong(1, { duration_sec: 220, hook_start_sec: 30, hook_end_sec: 80 }),
      makeSong(2),
    ];
    engine.start(q, { crossfadeSec: 6, volume: 90 });
    const [deckA] = fakeYT.players;

    engine.seek(50);
    expect(deckA.currentTime).toBe(50);
    expect(engine.getSnapshot().position).toBe(50);
    expect(engine.getSnapshot().playFull).toBe(false);

    // Seeking near the end inside the hook (< 80) keeps playFull=false so next song starts after hook
    engine.seek(76);
    expect(engine.getSnapshot().playFull).toBe(false);

    // Seeking past hook_end_sec (80s) enables playFull
    engine.seek(140);
    expect(deckA.currentTime).toBe(140);
    expect(engine.getSnapshot().position).toBe(140);
    expect(engine.getSnapshot().playFull).toBe(true);

    // Seeking before hook_start_sec (20s < 30s) or at/after hook_end_sec (140s >= 80s) enables playFull;
    // seeking back inside [hook_start_sec, hook_end_sec) restores automatic hook-out transition.
    engine.seek(20);
    expect(engine.getSnapshot().playFull).toBe(true);

    engine.seek(50);
    expect(engine.getSnapshot().playFull).toBe(false);

    engine.seek(140);
    expect(engine.getSnapshot().playFull).toBe(true);
    advanceEngine(1000, deckA);
    expect(engine.getSnapshot().state).toBe("playing");
    engine.stop();
  });

  it("advances live position clock and triggers hook-out fade even if YT getCurrentTime stagnates", () => {
    const engine = createEngine();
    const q = [makeSong(1, { hook_start_sec: 40, hook_end_sec: 50 }), makeSong(2)];
    engine.start(q, { crossfadeSec: 4, volume: 90 });

    // Advance without advancing FakeYTPlayer.currentTime (simulates frozen YT telemetry)
    advanceEngine(3000);
    expect(engine.getSnapshot().position).toBeGreaterThanOrEqual(42.5);
    expect(engine.getSnapshot().state).toBe("playing");

    // Crosses OUT - halfCrossfade (50 - 2 = 48s) -> starts mixing automatically into song 2
    advanceEngine(5500);
    expect(engine.getSnapshot().state).toBe("mixing");
    engine.stop();
  });

  it("centers 10s crossfade (5s before/after) and 4s crossfade (2s before/after) around hook OUT and incoming IN", () => {
    const engine10 = createEngine();
    engine10.start(
      [
        makeSong(1, { hook_start_sec: 30, hook_end_sec: 100 }),
        makeSong(2, { hook_start_sec: 40, hook_end_sec: 110 }),
      ],
      { crossfadeSec: 10, volume: 100 },
    );
    const [a10, b10] = fakeYT.players;
    advanceEngine(250);
    expect(b10.currentTime).toBe(35); // 40 - 10/2

    // At 94s (6s before OUT): still playing normally at 100% volume
    a10.setCurrentTime(94);
    advanceEngine(250);
    expect(engine10.getSnapshot().state).toBe("playing");
    expect(a10.volume).toBe(100);

    // At 95s (5s before OUT): crossfade begins -> a10 winds down while b10 ramps up from 35s (5s before IN)
    a10.setCurrentTime(95);
    advanceEngine(250);
    expect(engine10.getSnapshot().state).toBe("mixing");
    advanceEngine(5000, a10);
    expect(a10.volume).toBeLessThan(80);
    expect(b10.volume).toBeGreaterThan(60);

    advanceEngine(5200, a10);
    expect(engine10.getSnapshot().state).toBe("playing");
    expect(engine10.getSnapshot().activeDeck).toBe("B");
    expect(b10.volume).toBe(100);
    engine10.stop();

    // Verify 4s crossfade -> 2s before/after
    const engine4 = createEngine();
    engine4.start(
      [
        makeSong(1, { hook_start_sec: 30, hook_end_sec: 100 }),
        makeSong(2, { hook_start_sec: 40, hook_end_sec: 110 }),
      ],
      { crossfadeSec: 4, volume: 100 },
    );
    const a4 = fakeYT.players[2];
    const b4 = fakeYT.players[3];
    advanceEngine(250);
    expect(b4.currentTime).toBe(38); // 40 - 4/2

    a4.setCurrentTime(97);
    advanceEngine(250);
    expect(engine4.getSnapshot().state).toBe("playing");

    a4.setCurrentTime(98); // 2s before OUT
    advanceEngine(250);
    expect(engine4.getSnapshot().state).toBe("mixing");
    engine4.stop();
  });

  it("keeps idle deck muted during prefetch, unmutes incoming deck on crossfade, and unlocks autoplay fallback", () => {
    const engine = createEngine();
    const q = [makeSong(1, { hook_start_sec: 40, hook_end_sec: 100 }), makeSong(2)];
    engine.start(q, { crossfadeSec: 4, volume: 85 });
    const [deckA, deckB] = fakeYT.players;

    // Deck A starts unmuted at master volume while Deck B stays muted at 0 during prefetch
    advanceEngine(250);
    expect(deckA.muted).toBe(false);
    expect(deckA.volume).toBe(85);
    expect(deckB.muted).toBe(true);
    expect(deckB.volume).toBe(0);

    // If Deck A somehow becomes muted by browser policy, next tick unmutes it cleanly
    deckA.mute();
    advanceEngine(250, deckA);
    expect(deckA.muted).toBe(false);
    expect(deckA.volume).toBe(85);

    // Skip crossfades cleanly and unmutes Deck B while muting Deck A
    engine.skip();
    advanceEngine(1600, deckA);
    expect(engine.getSnapshot().activeDeck).toBe("B");
    expect(deckB.muted).toBe(false);
    expect(deckB.volume).toBe(85);
    expect(deckA.muted).toBe(true);
    expect(deckA.volume).toBe(0);
    engine.stop();
  });

  it("does not stall onTick or clock emission if YT deck methods throw before onReady", () => {
    const throwingDeckB = {
      // Simulate real YT.Player before onReady throwing on premature calls
      methodsActive: false,
    };
    const rawPlayers: Array<
      YTPlayerLike & {
        _ready?: (e: { target: YTPlayerLike }) => void;
        _state?: (e: { data: number; target: YTPlayerLike }) => void;
        _t: number;
        _playing: boolean;
      }
    > = [];

    const realLikeYT: YTNamespaceLike = {
      Player: class implements YTPlayerLike {
        _t = 0;
        _playing = false;
        _ready?: (e: { target: YTPlayerLike }) => void;
        _state?: (e: { data: number; target: YTPlayerLike }) => void;
        constructor(_el: HTMLElement | string, opts: YTPlayerOptions = {}) {
          this._ready = opts.events?.onReady;
          this._state = opts.events?.onStateChange;
          rawPlayers.push(this);
        }
        loadVideoById({ startSeconds = 0 }: { videoId: string; startSeconds?: number }) {
          this._t = startSeconds;
          this._playing = true;
          this._state?.({ data: 1, target: this });
        }
        cueVideoById() {}
        playVideo() {
          this._playing = true;
        }
        pauseVideo() {
          this._playing = false;
        }
        seekTo(s: number) {
          this._t = s;
        }
        setVolume() {
          if (this === rawPlayers[1] && !throwingDeckB.methodsActive) {
            throw new Error("Player not ready");
          }
        }
        mute() {
          if (this === rawPlayers[1] && !throwingDeckB.methodsActive) {
            throw new Error("Player not ready");
          }
        }
        unMute() {}
        isMuted() {
          return false;
        }
        getPlayerState() {
          return this._playing ? 1 : -1;
        }
        getCurrentTime() {
          return this._t;
        }
        getDuration() {
          return 200;
        }
        getVideoData() {
          return { video_id: "yt000000001" };
        }
        destroy() {}
      },
    };

    const snapshots: number[] = [];
    const engine = new PlayerEngine({
      YT: realLikeYT,
      deckAEl: "deck-a",
      deckBEl: "deck-b",
      clock: { now: () => nowMs },
      scheduler: {
        setInterval: (fn, ms) => window.setInterval(fn, ms),
        clearInterval: (id) => window.clearInterval(id),
      },
    });
    engine.subscribe((s) => snapshots.push(s.position));
    engine.start([makeSong(1, { hook_start_sec: 30, hook_end_sec: 90 }), makeSong(2)], {
      crossfadeSec: 6,
      volume: 90,
    });

    // Advance 500ms while Deck B would still throw if called before onReady
    advanceEngine(500);
    // Now fire Deck A onReady
    rawPlayers[0]._ready?.({ target: rawPlayers[0] });
    expect(engine.getSnapshot().state).toBe("playing");

    // Advance 3 seconds; position must keep ticking up cleanly even before Deck B is ready
    advanceEngine(3000);
    expect(engine.getSnapshot().position).toBeGreaterThanOrEqual(32.5);
    expect(snapshots[snapshots.length - 1]).toBeGreaterThan(32);

    // Deck B later becomes ready cleanly
    throwingDeckB.methodsActive = true;
    rawPlayers[1]._ready?.({ target: rawPlayers[1] });
    advanceEngine(250);
    engine.stop();
  });

  it("syncs position immediately on syncPosition() and pauses synthetic clock while buffering", () => {
    const engine = createEngine();
    const q = [makeSong(1, { hook_start_sec: 40, hook_end_sec: 100 }), makeSong(2)];
    const positions: number[] = [];
    engine.subscribe((s) => positions.push(s.position));

    engine.start(q, { crossfadeSec: 6, volume: 90 });
    const [deckA] = fakeYT.players;

    // Immediate frame sync picks up YT time update without waiting for 250ms tick
    deckA.setCurrentTime(41.2);
    engine.syncPosition();
    expect(positions[positions.length - 1]).toBe(41.2);

    // While YT is buffering, synthetic clock does not run ahead
    deckA.triggerState(FAKE_PLAYER_STATES.BUFFERING);
    advanceEngine(1000);
    expect(engine.getSnapshot().position).toBe(41.2);

    // Resuming PLAYING lets telemetry advance smoothly again
    deckA.triggerState(FAKE_PLAYER_STATES.PLAYING);
    deckA.setCurrentTime(41.8);
    engine.syncPosition();
    expect(engine.getSnapshot().position).toBe(41.8);
    engine.stop();
  });

  it("supports rapid consecutive skips (3 in a row) and transitions past hook OUT even if Deck B stalled", () => {
    const engine = createEngine();
    const q = [makeSong(1), makeSong(2), makeSong(3), makeSong(4), makeSong(5)];
    engine.start(q, { crossfadeSec: 4, volume: 90 });
    const [deckA, deckB] = fakeYT.players;
    advanceEngine(250);

    // 3 rapid skips in a row while mixing advance straight through Track 1 -> 2 -> 3 -> Track 4
    // Mark Deck B not to auto-emit before Track 5 prefetches so Track 4 -> 5 tests stalled idle deck fallback
    engine.skip();
    expect(engine.getSnapshot().state).toBe("mixing");
    engine.skip();
    deckA.autoEmitOnLoad = false;
    engine.skip();
    advanceEngine(1000, deckA);
    expect(engine.getSnapshot().track?.id).toBe("song-4");
    expect(engine.getSnapshot().skipped).toEqual(["song-1", "song-2", "song-3"]);

    // Verify transitions continue smoothly past Track 4's hook OUT even if idle deck stalls
    const activeDeck = engine.getSnapshot().activeDeck === "A" ? deckA : deckB;
    activeDeck.setCurrentTime(101);
    advanceEngine(1400, activeDeck);
    expect(engine.getSnapshot().track?.id).toBe("song-5");
    engine.stop();
  });

  it("rotates 5 pre-buffered decks in the same pool with zero reload on promotion", () => {
    const q = [1, 2, 3, 4, 5, 6].map((n) => makeSong(n, { hook_start_sec: 30, hook_end_sec: 90 }));
    const engine = new PlayerEngine({
      YT: fakeYT,
      deckAEl: "slot-0",
      deckBEl: "slot-1",
      deckPoolEls: ["slot-0", "slot-1", "slot-2", "slot-3", "slot-4"],
      clock: { now: () => nowMs },
      scheduler: {
        setInterval: (fn, ms) => window.setInterval(fn, ms),
        clearInterval: (id) => window.clearInterval(id),
      },
    });

    engine.start(q, { crossfadeSec: 6, volume: 100 });
    expect(fakeYT.players).toHaveLength(5);
    const [p0, p1, p2, p3, p4] = fakeYT.players;
    advanceEngine(250);

    // All 5 songs are pre-assigned and pre-buffered muted (slots 1..4 at hook_start - halfCrossfade = 27s)
    expect(p0.videoId).toBe("yt000000001");
    expect(p1.videoId).toBe("yt000000002");
    expect(p2.videoId).toBe("yt000000003");
    expect(p3.videoId).toBe("yt000000004");
    expect(p4.videoId).toBe("yt000000005");
    expect(p1.currentTime).toBe(27);
    expect(p2.currentTime).toBe(27);
    expect(p1.muted).toBe(true);
    expect(p2.muted).toBe(true);

    // Spy loadVideoById on Slot 1 and Slot 2: promoting them must NOT call loadVideoById again
    const loadSpy1 = vi.spyOn(p1, "loadVideoById");
    const loadSpy2 = vi.spyOn(p2, "loadVideoById");

    // Crossfade Song 1 -> Song 2 at 87s (90 - 3)
    p0.setCurrentTime(87);
    advanceEngine(250);
    expect(engine.getSnapshot().state).toBe("mixing");
    advanceEngine(6200, p0);

    const snap = engine.getSnapshot();
    expect(snap.activeDeck).toBe("B");
    expect(snap.track?.id).toBe("song-2");
    expect(snap.deckSlots.find((s) => s.slotIndex === 1)).toMatchObject({
      role: "live",
      deckLabel: "B",
    });
    expect(snap.deckSlots.find((s) => s.slotIndex === 2)).toMatchObject({
      role: "next",
      deckLabel: "A",
      ready: true,
    });
    // Retired Slot 0 now preloads song-6 in the background
    expect(p0.videoId).toBe("yt000000006");
    expect(loadSpy1).not.toHaveBeenCalled();
    expect(loadSpy2).not.toHaveBeenCalled();
    engine.stop();
  });

  it("forces parked idle decks to stay paused at pre-hook position even if YT emits PLAYING later", () => {
    const engine = createEngine();
    const q = [makeSong(1), makeSong(2, { hook_start_sec: 40, hook_end_sec: 100 })];
    engine.start(q, { crossfadeSec: 6, volume: 90 });
    const [, deckB] = fakeYT.players;
    advanceEngine(250);
    expect(deckB.state).toBe(FAKE_PLAYER_STATES.PAUSED);

    // Simulate YT auto-resuming playback on Deck B and drifting past pre-hook (37s -> 65s)
    deckB.setCurrentTime(65);
    deckB.triggerState(FAKE_PLAYER_STATES.PLAYING);
    expect(deckB.state).toBe(FAKE_PLAYER_STATES.PAUSED);
    expect(deckB.muted).toBe(true);
    expect(deckB.volume).toBe(0);
    expect(deckB.currentTime).toBe(37);
    engine.stop();
  });

  it("never mutes Deck A while opening is buffering before PLAYING", () => {
    const engine = createEngine();
    const q = [makeSong(1, { hook_start_sec: 30, hook_end_sec: 90 }), makeSong(2)];
    engine.start(q, { crossfadeSec: 6, volume: 90 });
    const [deckA] = fakeYT.players;

    // Simulate slow BUFFERING state for 3 seconds on startup before PLAYING fires
    deckA.triggerState(FAKE_PLAYER_STATES.BUFFERING);
    advanceEngine(3000);
    expect(deckA.muted).toBe(false);
    expect(engine.getSnapshot().needsAudioUnlock).toBe(false);

    deckA.triggerState(FAKE_PLAYER_STATES.PLAYING);
    advanceEngine(250);
    expect(deckA.muted).toBe(false);
    expect(deckA.volume).toBe(90);
    expect(engine.getSnapshot().state).toBe("playing");
    expect(engine.getSnapshot().needsAudioUnlock).toBe(false);
    engine.stop();
  });

  it("normalizes per-song volume consistently within Party and Sad vibes", () => {
    const engineSad = createEngine();
    engineSad.start(
      [
        makeSong(1, { energy: 1, vibes: ["Sad"] }),
        makeSong(2, { energy: 2, vibes: ["Sad"] }),
        makeSong(3, { energy: 3, vibes: ["Sad"] }),
      ],
      { crossfadeSec: 4, volume: 80, normalizeLoudness: true, setVibes: ["Sad"] },
    );
    const [sadA, sadB] = fakeYT.players;
    // Soft energy-1 Sad track gets gentle lift (80 * 0.925 * 1.1 = 81)
    expect(sadA.volume).toBe(81);
    advanceEngine(250);

    // Crossfades smoothly into energy-2 Sad baseline (80 * 0.925 * 1.0 = 74)
    engineSad.skip();
    advanceEngine(1000, sadA);
    expect(sadB.volume).toBe(74);

    // Crossfades into energy-3 track trimming loud drops (80 * 0.925 * 0.9 = 67)
    engineSad.skip();
    advanceEngine(1000, sadB);
    expect(sadA.volume).toBe(67);
    engineSad.stop();

    // Party vibe set baseline (80 -> energy 3 trimmed to 72, energy 2 stays 80, energy 1 lifted to 88)
    const engineParty = createEngine();
    engineParty.start(
      [makeSong(4, { energy: 3, vibes: ["Party"] }), makeSong(5, { energy: 1, vibes: ["Party"] })],
      { crossfadeSec: 4, volume: 80, normalizeLoudness: true, setVibes: ["Party"] },
    );
    const partyA = fakeYT.players[2];
    const partyB = fakeYT.players[3];
    expect(partyA.volume).toBe(72);
    advanceEngine(250);
    engineParty.skip();
    advanceEngine(1000, partyA);
    expect(partyB.volume).toBe(88);
    engineParty.stop();
  });
});
