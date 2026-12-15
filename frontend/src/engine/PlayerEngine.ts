import type { PlayEventKind, QueueSongItem } from "../api/types";
import {
  agentCountdown,
  agentError,
  agentHookMoved,
  agentHookOut,
  agentLoadTimeout,
  agentNextNotReady,
  agentOpening,
  agentPlayFull,
  agentPlayNext,
  agentSetFinished,
  agentSkip,
} from "./agentLines";
import { computeNormalizedTrackVolume } from "./loudness";
import { isConstrainedConnection } from "./network";
import type { YTNamespaceLike, YTPlayerLike } from "./ytLoader";

export type EngineState = "idle" | "opening" | "playing" | "holding" | "mixing" | "ended";
export type DeckKey = "A" | "B";
export type MixPhase = "idle" | "prefetch" | "mixing" | "holding";

export interface MixSignal {
  mix: number;
  out: number;
  inn: number;
  phase: MixPhase;
}

export interface EngineClock {
  now(): number;
}

export interface EngineScheduler {
  setInterval(cb: () => void, ms: number): number;
  clearInterval(id: number): void;
}

export interface EngineEventRecord {
  songId: string;
  event: PlayEventKind;
  atSec: number;
}

export interface DeckSlotSnapshot {
  slotIndex: number;
  role: "live" | "next" | "preload";
  deckLabel: DeckKey | null;
  song: QueueSongItem | null;
  ready: boolean;
}

export interface EngineSnapshot {
  state: EngineState;
  activeDeck: DeckKey;
  track: QueueSongItem | null;
  next: QueueSongItem | null;
  position: number;
  duration: number;
  playFull: boolean;
  paused: boolean;
  needsAudioUnlock: boolean;
  agentLine: string;
  queue: QueueSongItem[];
  index: number;
  played: string[];
  skipped: string[];
  deckSlots: DeckSlotSnapshot[];
}

export interface PlayerEngineOptions {
  YT: YTNamespaceLike;
  deckAEl: HTMLElement | string;
  deckBEl: HTMLElement | string;
  deckPoolEls?: Array<HTMLElement | string>;
  clock?: EngineClock;
  scheduler?: EngineScheduler;
  onEvent?: (record: EngineEventRecord) => void;
  onSongBlocked?: (songId: string) => void;
}

export interface StartOptions {
  crossfadeSec?: number;
  volume?: number;
  normalizeLoudness?: boolean;
  setVibes?: string[];
}

interface DeckSlot {
  slotIndex: number;
  element: HTMLElement | string;
  player: YTPlayerLike | null;
  ready: boolean;
  song: QueueSongItem | null;
  buffered: boolean;
  loadStartedAtMs: number | null;
}

const YT_STATES = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

const TICK_INTERVAL_MS = 250;
const FADE_INTERVAL_MS = 40;
const SKIP_FADE_SEC = 0.8;
const PLAY_FULL_END_MARGIN_SEC = 0.7;
const HOLD_LOAD_TIMEOUT_MS = 2500;
const HOLD_LOAD_TIMEOUT_SLOW_MS = 4500;
const STANDBY_STALL_RETRY_MS = 12_000;
const BLOCKABLE_YT_ERRORS = new Set([2, 5, 100, 101, 150, 153]);

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export class PlayerEngine {
  private readonly YT: YTNamespaceLike;
  private readonly deckAEl: HTMLElement | string;
  private readonly deckBEl: HTMLElement | string;
  private readonly deckPoolEls?: Array<HTMLElement | string>;
  private readonly clock: EngineClock;
  private readonly scheduler: EngineScheduler;
  private readonly onEvent?: (record: EngineEventRecord) => void;
  private readonly onSongBlocked?: (songId: string) => void;

  private listeners = new Set<(snapshot: EngineSnapshot) => void>();
  private mixListeners = new Set<(signal: MixSignal) => void>();
  private lastMixSignal: MixSignal = { mix: 0, out: 1, inn: 0, phase: "idle" };
  private slots: DeckSlot[] = [];
  private activeSlotIndex = 0;
  private nextSlotIndex: number | null = 1;

  private state: EngineState = "idle";
  private activeDeck: DeckKey = "A";
  private queue: QueueSongItem[] = [];
  private index = 0;
  private played: string[] = [];
  private skipped: string[] = [];
  private playFull = false;
  private autoFullFromSeek = false;
  private paused = false;
  private needsAudioUnlock = false;
  private openingFallbackTried = false;
  private crossfadeSec = 4;
  private masterVolume = 80;
  private normalizeLoudness = false;
  private setVibes: string[] = [];
  private agentLine = "";

  private tickTimerId: number | null = null;
  private fadeTimerId: number | null = null;

  private trackLoadStartedAtMs = 0;
  private lastRawYtTime: number | null = null;
  private lastEmittedPosSec = -1;
  private clockAnchorPosSec = 0;
  private clockAnchorAtMs = 0;
  private optimisticSeek: { songId: string; sec: number; expiresAtMs: number } | null = null;
  private pendingFadeSec: number | null = null;
  private pendingFadeKind: "hook_out" | "full" | "skip" = "hook_out";
  private fadeStartMs = 0;
  private lastFadeEmitMs = 0;
  private fadeDurationSec = 6;
  private fadeKind: "hook_out" | "full" | "skip" = "hook_out";
  private fadeFromSlotIndex = 0;
  private fadeToSlotIndex = 1;
  private fadeOutgoingSongId: string | null = null;

  constructor(options: PlayerEngineOptions) {
    this.YT = options.YT;
    this.deckAEl = options.deckAEl;
    this.deckBEl = options.deckBEl;
    this.deckPoolEls = options.deckPoolEls;
    this.clock = options.clock ?? performance;
    this.scheduler = options.scheduler ?? {
      setInterval: (cb, ms) => window.setInterval(cb, ms),
      clearInterval: (id) => window.clearInterval(id),
    };
    this.onEvent = options.onEvent;
    this.onSongBlocked = options.onSongBlocked;
  }

  subscribe(listener: (snapshot: EngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeMix(listener: (signal: MixSignal) => void): () => void {
    this.mixListeners.add(listener);
    listener(this.lastMixSignal);
    return () => {
      this.mixListeners.delete(listener);
    };
  }

  getSnapshot(): EngineSnapshot {
    const track = this.currentTrack();
    const next = this.nextTrack();
    const player = this.activePlayer();
    const position = this.getActivePosition();
    const rawDuration = this.safeGetDuration(player);
    const duration = track ? Math.max(track.duration_sec, rawDuration || track.duration_sec) : 0;
    const idleLabel = this.otherDeck(this.activeDeck);
    const deckSlots: DeckSlotSnapshot[] = this.slots.map((slot) => {
      if (slot.slotIndex === this.activeSlotIndex) {
        return {
          slotIndex: slot.slotIndex,
          role: "live",
          deckLabel: this.activeDeck,
          song: track,
          ready: slot.ready,
        };
      }
      if (slot.slotIndex === this.nextSlotIndex) {
        return {
          slotIndex: slot.slotIndex,
          role: "next",
          deckLabel: idleLabel,
          song: next,
          ready: slot.buffered,
        };
      }
      return {
        slotIndex: slot.slotIndex,
        role: "preload",
        deckLabel: null,
        song: slot.song,
        ready: slot.buffered,
      };
    });

    return {
      state: this.state,
      activeDeck: this.activeDeck,
      track,
      next,
      position,
      duration,
      playFull: this.playFull,
      paused: this.paused,
      needsAudioUnlock: this.needsAudioUnlock,
      agentLine: this.agentLine,
      queue: [...this.queue],
      index: this.index,
      played: [...this.played],
      skipped: [...this.skipped],
      deckSlots,
    };
  }

  start(queue: QueueSongItem[], opts: StartOptions = {}): void {
    this.cleanupTimers();
    this.destroyDecks();

    this.queue = queue.map((item) => ({
      ...item,
      artists: [...item.artists],
      vibes: [...item.vibes],
    }));
    this.index = 0;
    this.played = [];
    this.skipped = [];
    this.playFull = false;
    this.autoFullFromSeek = false;
    this.paused = false;
    this.needsAudioUnlock = false;
    this.openingFallbackTried = false;
    this.activeDeck = "A";
    this.activeSlotIndex = 0;
    this.crossfadeSec = clamp(opts.crossfadeSec ?? 4, 2, 10);
    this.masterVolume = clamp(opts.volume ?? 80, 0, 100);
    this.setVibes = opts.setVibes ? [...opts.setVibes] : [];
    this.normalizeLoudness = opts.normalizeLoudness ?? this.setVibes.length > 0;
    this.trackLoadStartedAtMs = this.clock.now();
    this.lastRawYtTime = null;
    this.lastEmittedPosSec = -1;
    this.clockAnchorPosSec = 0;
    this.clockAnchorAtMs = this.clock.now();
    this.pendingFadeSec = null;

    if (this.queue.length === 0) {
      this.state = "ended";
      this.agentLine = agentSetFinished();
      this.emit();
      return;
    }

    const first = this.queue[0];
    this.state = "opening";
    this.agentLine = agentOpening(first.title, first.hook_start_sec);

    const poolEls =
      this.deckPoolEls && this.deckPoolEls.length >= 2
        ? this.deckPoolEls
        : [this.deckAEl, this.deckBEl];

    this.nextSlotIndex = poolEls.length > 1 ? 1 : null;
    const isMultiDeckPool = poolEls.length > 2;

    this.slots = poolEls.map((el, slotIndex) => {
      const preSong =
        slotIndex === 0 ? first : isMultiDeckPool ? (this.queue[slotIndex] ?? null) : null;
      const slot: DeckSlot = {
        slotIndex,
        element: el,
        player: null,
        ready: false,
        song: preSong,
        buffered: false,
        loadStartedAtMs: null,
      };
      slot.player = this.createSlotPlayer(slotIndex, el, preSong, slotIndex === 0);
      return slot;
    });

    // Trigger synchronous initial load only when the player implementation is already callable
    // before onReady (e.g., FakeYT); real YT.Player triggers loadInitialSong inside onReady.
    const slot0 = this.slots[0];
    if (
      slot0?.player &&
      typeof slot0.player.getPlayerState === "function" &&
      slot0.player.getPlayerState() === YT_STATES.CUED &&
      typeof slot0.player.loadVideoById === "function"
    ) {
      for (const slot of this.slots) {
        slot.ready = true;
      }
      this.loadInitialSong(slot0.player, first);
    }

    this.tickTimerId = this.scheduler.setInterval(() => this.onTick(), TICK_INTERVAL_MS);
    this.emit();
  }

  skip(): void {
    if (this.state === "idle" || this.state === "ended") {
      return;
    }

    if (this.paused) {
      this.paused = false;
      this.safePlay(this.activePlayer());
    }

    // Pressing Skip while mixing cuts the previous outgoing song cleanly and advances immediately.
    if (this.state === "mixing") {
      this.completeCrossfade();
    }

    // Pressing Skip while already waiting on a slow background deck switches directly on the active deck.
    if (this.state === "holding" && this.pendingFadeKind === "skip") {
      this.switchDirectlyOnActiveDeck();
      return;
    }

    const track = this.currentTrack();
    if (!track) return;

    const currentPos = this.getActivePosition();
    this.recordSkipped(track.id);
    this.onEvent?.({ songId: track.id, event: "skip", atSec: currentPos });

    const next = this.nextTrack();
    if (!next) {
      this.finishSet();
      return;
    }

    this.agentLine = agentSkip(track.title, next.title);
    this.initiateOrHoldFade(SKIP_FADE_SEC, "skip");
  }

  togglePlayFull(): void {
    if (this.state !== "playing" && this.state !== "holding") {
      return;
    }
    const track = this.currentTrack();
    if (!track) return;

    this.playFull = !this.playFull;
    this.autoFullFromSeek = false;
    if (this.playFull) {
      this.agentLine = agentPlayFull(track.title);
    }
    this.emit();
  }

  pause(): void {
    if (this.state === "idle" || this.state === "ended" || this.paused) {
      return;
    }
    this.clockAnchorPosSec = this.getActivePosition();
    this.clockAnchorAtMs = this.clock.now();
    this.paused = true;
    this.safePause(this.activePlayer());
    if (this.state === "mixing") {
      this.safePause(this.getSlotPlayer(this.fadeToSlotIndex));
    }
    this.emit();
  }

  resume(): void {
    if (this.state === "idle" || this.state === "ended") {
      return;
    }
    this.clockAnchorAtMs = this.clock.now();
    this.paused = false;
    const activePlayer = this.activePlayer();
    if (activePlayer) {
      this.syncActiveAudio(activePlayer, this.getTargetVolume());
      this.safePlay(activePlayer);
    }
    if (this.state === "mixing") {
      const incoming = this.getSlotPlayer(this.fadeToSlotIndex);
      if (incoming) {
        if (this.masterVolume > 0) this.safeUnMute(incoming);
        this.safePlay(incoming);
      }
    }
    this.emit();
  }

  unlockAudio(): void {
    if (this.state === "idle" || this.state === "ended") {
      return;
    }
    this.needsAudioUnlock = false;
    const activePlayer = this.activePlayer();
    if (activePlayer) {
      if (this.masterVolume > 0) {
        this.safeUnMute(activePlayer);
        this.safeSetVolume(activePlayer, this.getTargetVolume());
      }
      const ytState = this.safeGetPlayerState(activePlayer);
      if (!this.paused && ytState !== YT_STATES.PLAYING) {
        this.safePlay(activePlayer);
      }
    }
    if (this.state === "mixing") {
      this.applyFadeStep();
    }
    this.emit();
  }

  insertNext(song: QueueSongItem): void {
    if (this.state === "idle" || this.state === "ended") {
      return;
    }
    const copy: QueueSongItem = { ...song, artists: [...song.artists], vibes: [...song.vibes] };
    this.queue.splice(this.index + 1, 0, copy);
    this.agentLine = agentPlayNext(copy.title);

    this.syncPoolAssignments();
    this.emit();
  }

  removeNext(): void {
    const next = this.nextTrack();
    if (!next || this.state === "mixing" || this.state === "ended") {
      return;
    }
    this.queue.splice(this.index + 1, 1);
    this.onEvent?.({ songId: next.id, event: "remove", atSec: 0 });
    this.syncPoolAssignments();
    this.emit();
  }

  appendQueue(songs: QueueSongItem[]): number {
    const seen = new Set(this.queue.map((item) => item.id));
    let added = 0;
    for (const song of songs) {
      if (!seen.has(song.id)) {
        seen.add(song.id);
        this.queue.push({ ...song, artists: [...song.artists], vibes: [...song.vibes] });
        added += 1;
      }
    }
    if (added > 0) {
      this.syncPoolAssignments();
      this.emit();
    }
    return added;
  }

  seek(seconds: number): void {
    if (this.state === "idle" || this.state === "ended" || this.state === "mixing") {
      return;
    }
    const track = this.currentTrack();
    const player = this.activePlayer();
    if (!track || !player) return;

    const maxDuration = Math.max(
      track.duration_sec,
      this.safeGetDuration(player) || track.duration_sec,
    );
    const targetSec = clamp(seconds, 0, Math.max(1, maxDuration - 1));
    this.safeSeekTo(player, targetSec);
    this.lastRawYtTime = targetSec;
    this.clockAnchorPosSec = targetSec;
    this.clockAnchorAtMs = this.clock.now();
    this.optimisticSeek = {
      songId: track.id,
      sec: targetSec,
      expiresAtMs: this.clock.now() + 700,
    };

    // Seeking outside [hook_start_sec, hook_end_sec) switches to full-song playback;
    // seeking back inside [hook_start_sec, hook_end_sec) restores automatic hook-out transition.
    const outsideHook = targetSec < track.hook_start_sec || targetSec >= track.hook_end_sec;
    if (outsideHook && !this.playFull) {
      this.playFull = true;
      this.autoFullFromSeek = true;
      this.agentLine = agentPlayFull(track.title);
    } else if (!outsideHook && this.autoFullFromSeek) {
      this.playFull = false;
      this.autoFullFromSeek = false;
    }
    if (
      this.state === "holding" &&
      targetSec < this.getEffectiveOutSec(track) - this.crossfadeSec / 2
    ) {
      this.state = "playing";
      this.pendingFadeSec = null;
    }
    this.emit();
  }

  setHook(
    startSec: number,
    endSec: number,
    kind: "drag" | "click" = "drag",
  ): { songId: string; startSec: number; endSec: number; kind: "drag" | "click" } | null {
    const track = this.currentTrack();
    if (!track) return null;
    track.hook_start_sec = startSec;
    track.hook_end_sec = endSec;
    this.safeSeekTo(this.activePlayer(), startSec);
    this.agentLine = agentHookMoved(startSec, endSec);
    this.emit();
    return { songId: track.id, startSec, endSec, kind };
  }

  setCrossfadeSec(seconds: number): void {
    this.crossfadeSec = clamp(seconds, 2, 10);
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = clamp(volume, 0, 100);
    if (this.state === "playing" || this.state === "holding" || this.state === "opening") {
      const activePlayer = this.activePlayer();
      if (activePlayer) {
        this.syncActiveAudio(activePlayer, this.getTargetVolume());
      }
    } else if (this.state === "mixing") {
      this.applyFadeStep();
    }
  }

  stop(): void {
    if (this.state === "idle") return;
    this.finishSet();
  }

  /** High-frequency browser frame sync: reads YT currentTime immediately and emits only on visible change. */
  syncPosition(): void {
    if (this.state === "idle" || this.state === "ended" || this.paused) {
      return;
    }
    const track = this.currentTrack();
    const activeSlot = this.activeSlot();
    const player = activeSlot?.player ?? null;
    if (!track || !player) return;

    if (this.state === "opening") {
      const cur = this.safeGetCurrentTime(player);
      const ytState = activeSlot?.ready ? this.safeGetPlayerState(player) : undefined;
      if (cur > 0 || ytState === YT_STATES.PLAYING) {
        this.state = "playing";
        this.clockAnchorPosSec = cur > 0 ? cur : track.hook_start_sec;
        this.clockAnchorAtMs = this.clock.now();
        this.emit();
        return;
      }
    }

    const pos = this.getActivePosition();
    if (this.state !== "mixing") {
      const outSec = this.getEffectiveOutSec(track);
      const timeToOut = outSec - pos;
      const lead = this.playFull ? this.crossfadeSec : this.crossfadeSec / 2;
      if (timeToOut <= 0 || (this.isNextBuffered() && timeToOut <= lead)) {
        this.onTick();
        return;
      }
    }
    const secondChanged = Math.floor(pos) !== Math.floor(this.lastEmittedPosSec);
    if (secondChanged || Math.abs(pos - this.lastEmittedPosSec) >= 0.04) {
      this.emit();
    }
  }

  private createSlotPlayer(
    slotIndex: number,
    element: HTMLElement | string,
    initialSong: QueueSongItem | null,
    isInitialActive: boolean,
  ): YTPlayerLike {
    const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:5173";
    let mountTarget: HTMLElement | string = element;
    if (typeof document !== "undefined" && typeof element !== "string") {
      element.innerHTML = "";
      const ytSlot = document.createElement("div");
      ytSlot.className = "hl-deck-yt-slot";
      element.appendChild(ytSlot);
      mountTarget = ytSlot;
    }

    const startOffset =
      initialSong && !isInitialActive
        ? Math.max(0, Math.floor(initialSong.hook_start_sec - this.crossfadeSec / 2))
        : initialSong
          ? Math.floor(initialSong.hook_start_sec)
          : 0;

    return new this.YT.Player(mountTarget, {
      videoId: initialSong?.youtube_id,
      width: "100%",
      height: 220,
      playerVars: {
        controls: 1,
        disablekb: 1,
        rel: 0,
        playsinline: 1,
        iv_load_policy: 3,
        modestbranding: 1,
        fs: 0,
        cc_load_policy: 0,
        origin,
        ...(isInitialActive && initialSong
          ? {
              autoplay: 1,
              mute: 0,
              start: startOffset,
            }
          : {
              mute: 1,
              ...(initialSong ? { start: startOffset } : {}),
            }),
      },
      events: {
        onReady: ({ target }) => {
          const slot = this.slots[slotIndex];
          if (!slot) return;
          slot.ready = true;
          if (slotIndex === this.activeSlotIndex && this.queue[0] && this.state === "opening") {
            this.loadInitialSong(target, this.queue[0]);
            return;
          }
          if (
            slotIndex !== this.activeSlotIndex &&
            this.state !== "idle" &&
            this.state !== "ended"
          ) {
            this.safeSetLowQuality(target);
            // Defer standby slots 2+ while slot 0 is still opening so initial playback gets full bandwidth.
            if (this.state === "opening" && slotIndex > 1) {
              return;
            }
            if (slot.song && !slot.buffered) {
              this.loadSlotTrack(slot, slot.song);
            } else {
              this.syncPoolAssignments();
            }
          }
        },
        onStateChange: ({ data }) => this.handleSlotState(slotIndex, data),
        onError: ({ data }) => this.handleSlotError(slotIndex, data),
      },
    });
  }

  private loadInitialSong(player: YTPlayerLike, song: QueueSongItem): void {
    this.needsAudioUnlock = false;
    this.openingFallbackTried = false;
    this.trackLoadStartedAtMs = this.clock.now();
    this.lastRawYtTime = song.hook_start_sec;
    this.clockAnchorPosSec = song.hook_start_sec;
    this.clockAnchorAtMs = this.clock.now();
    this.safeSetLowQuality(player);
    if (this.masterVolume > 0) {
      this.safeUnMute(player);
    }
    this.safeSetVolume(player, this.getTargetVolume(song));
    let alreadyNearHook = false;
    try {
      const videoId = player.getVideoData?.()?.video_id;
      const ytState = this.safeGetPlayerState(player);
      const curTime = this.safeGetCurrentTime(player);
      alreadyNearHook =
        videoId === song.youtube_id &&
        (ytState === YT_STATES.PLAYING || curTime >= Math.max(0, song.hook_start_sec - 2));
    } catch {
      alreadyNearHook = false;
    }
    if (alreadyNearHook) {
      this.safePlay(player);
    } else {
      this.safeLoadVideo(player, song.youtube_id, song.hook_start_sec);
    }
    this.onEvent?.({ songId: song.id, event: "start", atSec: song.hook_start_sec });
  }

  private handleSlotState(slotIndex: number, ytState: number): void {
    if (this.state === "idle" || this.state === "ended") return;

    const slot = this.slots[slotIndex];
    if (!slot) return;

    if (slotIndex === this.activeSlotIndex) {
      const player = slot.player;
      if (ytState === YT_STATES.PLAYING) {
        const cur = this.safeGetCurrentTime(player);
        const track = this.currentTrack();
        const withinZeroGrace =
          cur === 0 &&
          Boolean(track && track.hook_start_sec > 2) &&
          this.clock.now() - this.trackLoadStartedAtMs < 2000;
        const startPos = withinZeroGrace
          ? (track?.hook_start_sec ?? 0)
          : cur > 0
            ? cur
            : (track?.hook_start_sec ?? 0);

        if (this.state === "opening" || this.paused) {
          if (this.state === "opening") {
            this.state = "playing";
          }
          this.paused = false;
          this.lastRawYtTime = startPos;
          this.clockAnchorPosSec = startPos;
          this.clockAnchorAtMs = this.clock.now();
          if (player) {
            if (!this.openingFallbackTried && this.masterVolume > 0) {
              this.needsAudioUnlock = false;
              this.safeUnMute(player);
            }
            this.syncActiveAudio(player, this.getTargetVolume());
            if (this.masterVolume > 0 && this.safeIsMuted(player) === true) {
              this.needsAudioUnlock = true;
            }
          }
          this.emit();
          return;
        }
      }
      if ((this.state === "playing" || this.state === "holding") && ytState === YT_STATES.ENDED) {
        this.handleActiveEnded();
      }
      return;
    }

    // Ignore incoming deck state updates once it is actively mixing in
    if (this.state === "mixing" && slotIndex === this.fadeToSlotIndex) {
      return;
    }

    // Any idle or standby slot must stay strictly muted and paused while parked,
    // even if YouTube emits PLAYING after an earlier CUED/PAUSED state.
    this.safeMute(slot.player);
    this.safeSetVolume(slot.player, 0);
    if (ytState === YT_STATES.PLAYING) {
      this.safePause(slot.player);
      if (slot.song) {
        const parkSec = Math.max(0, slot.song.hook_start_sec - this.crossfadeSec / 2);
        if (Math.abs(this.safeGetCurrentTime(slot.player) - parkSec) > 1.5) {
          this.safeSeekTo(slot.player, parkSec);
        }
      }
    }

    // Standby/next slot finished buffering or cued -> mark buffered cleanly
    const song = slot.song;
    if (!song || slot.buffered) {
      return;
    }

    if (
      ytState === YT_STATES.PLAYING ||
      ytState === YT_STATES.CUED ||
      ytState === YT_STATES.PAUSED
    ) {
      let loadedVideoId: string | undefined;
      try {
        loadedVideoId = slot.player?.getVideoData?.()?.video_id;
      } catch {
        loadedVideoId = undefined;
      }
      if (ytState === YT_STATES.PAUSED && loadedVideoId && loadedVideoId !== song.youtube_id) {
        return;
      }
      slot.buffered = true;
      slot.loadStartedAtMs = null;

      if (
        slotIndex === this.nextSlotIndex &&
        this.state === "holding" &&
        this.pendingFadeSec !== null
      ) {
        const fadeSec = this.pendingFadeSec;
        const kind = this.pendingFadeKind;
        this.pendingFadeSec = null;
        this.startCrossfade(fadeSec, kind);
      } else {
        this.emit();
      }
    }
  }

  private handleSlotError(slotIndex: number, code: number): void {
    if (this.state === "idle" || this.state === "ended") return;

    const shouldBlock = BLOCKABLE_YT_ERRORS.has(code);
    if (slotIndex === this.activeSlotIndex) {
      const track = this.currentTrack();
      if (!track) return;
      if (shouldBlock) {
        this.onSongBlocked?.(track.id);
      }
      this.recordSkipped(track.id);
      this.onEvent?.({
        songId: track.id,
        event: "error",
        atSec: this.safeGetCurrentTime(this.activePlayer()),
      });
      this.agentLine = agentError(track.title);

      if (this.index + 1 >= this.queue.length) {
        this.finishSet();
        return;
      }

      // If next pre-buffered slot in the multi-deck pool is already warm, swap cleanly to it;
      // otherwise reuse the active deck.
      const nextSlot = this.nextSlot();
      if (this.slots.length > 2 && nextSlot?.ready && nextSlot.player && nextSlot.song) {
        this.safeMute(this.activePlayer());
        this.safeSetVolume(this.activePlayer(), 0);
        this.safeStop(this.activePlayer());
        const oldActive = this.activeSlot();
        if (oldActive) {
          oldActive.song = null;
          oldActive.buffered = false;
        }
        this.activeDeck = this.otherDeck(this.activeDeck);
        this.activeSlotIndex = nextSlot.slotIndex;
        this.advanceTrackCursor();
        this.state = "playing";
        const replacement = this.currentTrack();
        if (replacement) {
          this.trackLoadStartedAtMs = this.clock.now();
          this.lastRawYtTime = replacement.hook_start_sec;
          this.clockAnchorPosSec = replacement.hook_start_sec;
          this.clockAnchorAtMs = this.clock.now();
          this.syncActiveAudio(nextSlot.player, this.getTargetVolume(replacement));
          this.safeSeekTo(nextSlot.player, replacement.hook_start_sec);
          this.safePlay(nextSlot.player);
          this.onEvent?.({
            songId: replacement.id,
            event: "start",
            atSec: replacement.hook_start_sec,
          });
        }
        this.syncPoolAssignments();
        this.emit();
        return;
      }

      this.advanceTrackCursor();
      const replacement = this.currentTrack();
      if (replacement) {
        const idlePlayer = this.nextSlot()?.player ?? null;
        this.safeMute(idlePlayer);
        this.safeSetVolume(idlePlayer, 0);
        this.safeStop(idlePlayer);
        const player = this.activePlayer();
        this.trackLoadStartedAtMs = this.clock.now();
        this.lastRawYtTime = replacement.hook_start_sec;
        this.clockAnchorPosSec = replacement.hook_start_sec;
        this.clockAnchorAtMs = this.clock.now();
        const activeSlot = this.activeSlot();
        if (activeSlot) {
          activeSlot.song = replacement;
        }
        if (player) {
          this.syncActiveAudio(player, this.getTargetVolume(replacement));
          this.safeLoadVideo(player, replacement.youtube_id, replacement.hook_start_sec);
        }
        this.state = "playing";
        this.onEvent?.({
          songId: replacement.id,
          event: "start",
          atSec: replacement.hook_start_sec,
        });
        this.syncPoolAssignments();
      }
      this.emit();
      return;
    }

    this.dropSlotSong(slotIndex, shouldBlock);
  }

  private dropSlotSong(slotIndex: number, markBlocked: boolean): void {
    const slot = this.slots[slotIndex];
    const song = slot?.song ?? null;
    if (!slot || !song) {
      if (slotIndex === this.nextSlotIndex && this.state === "holding") {
        if (this.pendingFadeSec !== null) {
          this.finishSet();
        } else {
          this.state = "playing";
        }
      }
      return;
    }

    if (markBlocked) {
      this.onSongBlocked?.(song.id);
      this.agentLine = agentError(song.title);
    } else if (slotIndex === this.nextSlotIndex) {
      this.agentLine = agentLoadTimeout(song.title);
    }
    this.recordSkipped(song.id);
    this.onEvent?.({ songId: song.id, event: "error", atSec: 0 });

    const qIdx = this.queue.findIndex((item, i) => i > this.index && item.id === song.id);
    if (qIdx !== -1) {
      this.queue.splice(qIdx, 1);
    }
    slot.song = null;
    slot.buffered = false;
    slot.loadStartedAtMs = null;

    this.syncPoolAssignments();
    if (!this.nextTrack() && this.state === "holding") {
      if (this.pendingFadeSec !== null) {
        this.finishSet();
        return;
      }
      this.state = "playing";
      this.pendingFadeSec = null;
    }
    this.emit();
  }

  private handleActiveEnded(): void {
    const track = this.currentTrack();
    if (track && !this.skipped.includes(track.id)) {
      this.recordPlayed(track.id);
      this.onEvent?.({
        songId: track.id,
        event: this.playFull ? "full" : "hook_out",
        atSec: this.getEffectiveOutSec(track),
      });
    }

    if (this.index + 1 >= this.queue.length) {
      this.finishSet();
      return;
    }

    this.switchDirectlyOnActiveDeck();
  }

  private onTick(): void {
    if (this.state === "idle" || this.state === "ended" || this.state === "mixing") {
      return;
    }
    const track = this.currentTrack();
    if (!track) return;

    const activeSlot = this.activeSlot();
    const player = activeSlot?.player ?? null;

    // Keep all non-active slots strictly muted and paused while not mixing
    for (const slot of this.slots) {
      if (slot.slotIndex !== this.activeSlotIndex && slot.ready) {
        this.safeMute(slot.player);
        this.safeSetVolume(slot.player, 0);
        if (this.safeGetPlayerState(slot.player) === YT_STATES.PLAYING) {
          this.safePause(slot.player);
          if (slot.song) {
            const parkSec = Math.max(0, slot.song.hook_start_sec - this.crossfadeSec / 2);
            if (Math.abs(this.safeGetCurrentTime(slot.player) - parkSec) > 1.5) {
              this.safeSeekTo(slot.player, parkSec);
            }
          }
        }
      }
    }

    if (this.paused) {
      const ytStateWhenPaused = activeSlot?.ready ? this.safeGetPlayerState(player) : undefined;
      if (ytStateWhenPaused !== YT_STATES.PLAYING) {
        return;
      }
      this.paused = false;
    }

    if (this.state === "opening") {
      const cur = this.safeGetCurrentTime(player);
      const ytState = activeSlot?.ready ? this.safeGetPlayerState(player) : undefined;
      if (cur > 0 || ytState === YT_STATES.PLAYING) {
        this.state = "playing";
        this.clockAnchorPosSec = cur > 0 ? cur : track.hook_start_sec;
        this.clockAnchorAtMs = this.clock.now();
        if (player && activeSlot?.ready) {
          if (!this.openingFallbackTried && this.masterVolume > 0) {
            this.needsAudioUnlock = false;
            this.safeUnMute(player);
          }
          this.syncActiveAudio(player, this.getTargetVolume());
        }
      } else if (ytState === YT_STATES.BUFFERING) {
        // Video is actively buffering unmuted — never force-mute while YouTube loads.
        this.trackLoadStartedAtMs = this.clock.now();
      } else if (
        activeSlot?.ready &&
        !this.openingFallbackTried &&
        this.clock.now() - this.trackLoadStartedAtMs >= 2500
      ) {
        this.openingFallbackTried = true;
        this.needsAudioUnlock = true;
        this.safeMute(player);
        this.safePlay(player);
      }
    } else if (player && activeSlot?.ready) {
      if (!this.needsAudioUnlock && this.masterVolume > 0 && this.safeIsMuted(player) === true) {
        this.safeUnMute(player);
        this.safeSetVolume(player, this.getTargetVolume());
      }
    }

    // Ensure every ready standby/next slot has its assigned queue track loaded
    this.syncPoolAssignments();

    const next = this.nextTrack();
    const nextSlot = this.nextSlot();
    const holdTimeoutMs = isConstrainedConnection()
      ? HOLD_LOAD_TIMEOUT_SLOW_MS
      : HOLD_LOAD_TIMEOUT_MS;
    if (
      this.state === "holding" &&
      next &&
      nextSlot &&
      !nextSlot.buffered &&
      nextSlot.loadStartedAtMs !== null &&
      this.clock.now() - nextSlot.loadStartedAtMs >= holdTimeoutMs
    ) {
      this.switchDirectlyOnActiveDeck();
      return;
    }

    // Recover silently stalled standby/next slots on flaky networks without blocking playback
    const now = this.clock.now();
    for (const slot of this.slots) {
      if (
        slot.slotIndex !== this.activeSlotIndex &&
        slot.ready &&
        slot.song &&
        !slot.buffered &&
        slot.loadStartedAtMs !== null &&
        now - slot.loadStartedAtMs >= STANDBY_STALL_RETRY_MS
      ) {
        this.loadSlotTrack(slot, slot.song);
      }
    }

    const timeToOut = this.getTimeToOut();
    if (timeToOut === null) {
      this.emit();
      return;
    }

    const halfFade = this.crossfadeSec / 2;
    const preFadeLead = this.playFull ? this.crossfadeSec : halfFade;

    if (
      this.state === "playing" &&
      next &&
      timeToOut > preFadeLead &&
      timeToOut <= preFadeLead + 5
    ) {
      const countdown = Math.max(1, Math.ceil(timeToOut - preFadeLead));
      this.agentLine = agentCountdown(next.title, countdown);
    }

    if (timeToOut <= preFadeLead) {
      if (next) {
        const outSec = this.getEffectiveOutSec(track);
        const kind = this.playFull ? "full" : "hook_out";
        if (this.isNextBuffered()) {
          this.agentLine = agentHookOut(outSec, track.energy, next.energy);
          this.startCrossfade(this.crossfadeSec, kind);
        } else if (timeToOut <= 0) {
          this.pendingFadeKind = kind;
          this.switchDirectlyOnActiveDeck();
          return;
        } else if (this.state !== "holding") {
          this.enterHolding(this.crossfadeSec, kind);
        }
      } else if (timeToOut <= 0) {
        this.recordPlayed(track.id);
        this.onEvent?.({
          songId: track.id,
          event: this.playFull ? "full" : "hook_out",
          atSec: this.getEffectiveOutSec(track),
        });
        this.finishSet();
        return;
      }
    }

    this.emit();
  }

  private syncPoolAssignments(): void {
    if (this.state === "idle" || this.state === "ended" || this.state === "mixing") return;

    // On slow/metered connections, buffer at most next + 1 standby so primary playback never starves
    const maxStandby = isConstrainedConnection() ? 2 : Math.max(1, this.slots.length - 1);
    const desiredCount = Math.min(Math.max(1, this.slots.length - 1), maxStandby);
    const desiredSongs = this.queue.slice(this.index + 1, this.index + 1 + desiredCount);
    const desiredIds = new Set(desiredSongs.map((s) => s.id));

    const freeSlots: DeckSlot[] = [];
    const alreadyAssignedIds = new Set<string>();

    for (const slot of this.slots) {
      if (slot.slotIndex === this.activeSlotIndex) continue;
      if (this.state === "opening" && slot.slotIndex > 1) continue;
      if (slot.song && desiredIds.has(slot.song.id)) {
        alreadyAssignedIds.add(slot.song.id);
        if (slot.ready && !slot.buffered && slot.loadStartedAtMs === null) {
          this.loadSlotTrack(slot, slot.song);
        }
      } else {
        freeSlots.push(slot);
      }
    }

    const missingSongs = desiredSongs.filter((s) => !alreadyAssignedIds.has(s.id));
    for (const freeSlot of freeSlots) {
      if (this.state === "opening" && freeSlot.slotIndex > 1) continue;
      const targetSong = missingSongs.shift() ?? null;
      if (targetSong) {
        this.loadSlotTrack(freeSlot, targetSong);
      } else {
        freeSlot.song = null;
        freeSlot.buffered = false;
        freeSlot.loadStartedAtMs = null;
      }
    }

    const nextSong = this.nextTrack();
    if (nextSong) {
      const matched = this.slots.find(
        (s) => s.slotIndex !== this.activeSlotIndex && s.song?.id === nextSong.id,
      );
      this.nextSlotIndex = matched?.slotIndex ?? this.firstIdleSlotIndex();
    } else {
      this.nextSlotIndex = this.firstIdleSlotIndex();
    }
  }

  private loadSlotTrack(slot: DeckSlot, song: QueueSongItem): void {
    slot.song = song;
    slot.buffered = false;
    slot.loadStartedAtMs = this.clock.now();
    if (!slot.ready || !slot.player || typeof slot.player.loadVideoById !== "function") {
      return;
    }

    const incomingPreStart = Math.max(0, song.hook_start_sec - this.crossfadeSec / 2);
    try {
      this.safeMute(slot.player);
      this.safeSetVolume(slot.player, 0);
      this.safeSetLowQuality(slot.player);
      slot.player.loadVideoById({ videoId: song.youtube_id, startSeconds: incomingPreStart });
    } catch {
      this.dropSlotSong(slot.slotIndex, false);
    }
  }

  private initiateOrHoldFade(fadeSec: number, kind: "hook_out" | "full" | "skip"): void {
    const next = this.nextTrack();
    if (!next) {
      this.finishSet();
      return;
    }

    this.syncPoolAssignments();

    if (this.isNextBuffered()) {
      this.startCrossfade(fadeSec, kind);
    } else {
      this.enterHolding(fadeSec, kind);
      this.emit();
    }
  }

  private enterHolding(fadeSec: number, kind: "hook_out" | "full" | "skip"): void {
    this.state = "holding";
    this.pendingFadeSec = fadeSec;
    this.pendingFadeKind = kind;
    const nextSlot = this.nextSlot();
    if (nextSlot) {
      nextSlot.loadStartedAtMs = this.clock.now();
    }
    this.agentLine = agentNextNotReady();
  }

  private startCrossfade(fadeSec: number, kind: "hook_out" | "full" | "skip"): void {
    const track = this.currentTrack();
    const next = this.nextTrack();
    const incomingSlot = this.nextSlot();
    if (!track || !next || !incomingSlot?.player) return;

    this.clearFadeTimer();
    this.state = "mixing";
    this.fadeStartMs = this.clock.now();
    this.lastFadeEmitMs = this.fadeStartMs;
    this.fadeDurationSec = Math.max(0.1, fadeSec);
    this.fadeKind = kind;
    this.fadeFromSlotIndex = this.activeSlotIndex;
    this.fadeToSlotIndex = incomingSlot.slotIndex;
    this.fadeOutgoingSongId = track.id;

    const incomingStartSec =
      kind === "hook_out"
        ? Math.max(0, next.hook_start_sec - this.fadeDurationSec / 2)
        : next.hook_start_sec;
    const currentIncomingTime = this.safeGetCurrentTime(incomingSlot.player);
    if (Math.abs(currentIncomingTime - incomingStartSec) > 1.5) {
      this.safeSeekTo(incomingSlot.player, incomingStartSec);
    }
    if (!this.needsAudioUnlock && this.masterVolume > 0) {
      this.safeUnMute(incomingSlot.player);
    }
    this.safeSetVolume(incomingSlot.player, 0);
    this.safePlay(incomingSlot.player);
    this.onEvent?.({ songId: next.id, event: "start", atSec: incomingStartSec });

    this.applyFadeStep();
    this.fadeTimerId = this.scheduler.setInterval(() => this.onFadeTick(), FADE_INTERVAL_MS);
    this.emit();
  }

  private onFadeTick(): void {
    if (this.paused || this.state !== "mixing") return;
    const p = this.applyFadeStep();
    if (p >= 1) {
      this.completeCrossfade();
    } else {
      const now = this.clock.now();
      if (now - this.lastFadeEmitMs >= 240) {
        this.lastFadeEmitMs = now;
        this.emit();
      }
    }
  }

  private applyFadeStep(): number {
    const elapsedSec = Math.max(0, (this.clock.now() - this.fadeStartMs) / 1000);
    const p = clamp(elapsedSec / this.fadeDurationSec, 0, 1);

    const cosFactor = Math.cos((p * Math.PI) / 2);
    const sinFactor = Math.sin((p * Math.PI) / 2);
    const outTarget = this.getTargetVolume(this.currentTrack());
    const inTarget = this.getTargetVolume(this.nextTrack());
    const outVol = Math.round(
      outTarget * (this.fadeKind === "skip" ? Math.pow(cosFactor, 1.5) : cosFactor),
    );
    const inVol = Math.round(
      inTarget * (this.fadeKind === "skip" ? Math.pow(sinFactor, 1.2) : sinFactor),
    );

    const outPlayer = this.getSlotPlayer(this.fadeFromSlotIndex);
    const inPlayer = this.getSlotPlayer(this.fadeToSlotIndex);
    this.safeSetVolume(outPlayer, outVol);
    if (outVol === 0) {
      this.safeMute(outPlayer);
    }
    if (inPlayer) {
      if (inVol > 0 && !this.needsAudioUnlock && this.safeIsMuted(inPlayer) === true) {
        this.safeUnMute(inPlayer);
      }
      this.safeSetVolume(inPlayer, inVol);
    }
    this.emitMix({ mix: p, out: cosFactor, inn: sinFactor, phase: "mixing" });
    return p;
  }

  private completeCrossfade(): void {
    this.clearFadeTimer();

    const outgoingSlot = this.slots[this.fadeFromSlotIndex];
    const incomingSlot = this.slots[this.fadeToSlotIndex];
    if (outgoingSlot?.player) {
      this.safeMute(outgoingSlot.player);
      this.safeSetVolume(outgoingSlot.player, 0);
      this.safePause(outgoingSlot.player);
      outgoingSlot.song = null;
      outgoingSlot.buffered = false;
      outgoingSlot.loadStartedAtMs = null;
    }
    if (this.fadeOutgoingSongId && this.fadeKind !== "skip") {
      this.recordPlayed(this.fadeOutgoingSongId);
      const oldTrack = this.currentTrack();
      this.onEvent?.({
        songId: this.fadeOutgoingSongId,
        event: this.fadeKind,
        atSec: oldTrack ? this.getEffectiveOutSec(oldTrack) : 0,
      });
    }

    this.activeDeck = this.otherDeck(this.activeDeck);
    this.activeSlotIndex = this.fadeToSlotIndex;
    const prevFadeKind = this.fadeKind;
    const completedHalfFade = prevFadeKind === "hook_out" ? this.fadeDurationSec / 2 : 0;
    this.advanceTrackCursor();
    this.fadeOutgoingSongId = null;
    this.state = "playing";

    const incoming = this.currentTrack();
    if (incoming) {
      if (incomingSlot) {
        incomingSlot.song = incoming;
      }
      if (incomingSlot?.player) {
        this.syncActiveAudio(incomingSlot.player, this.getTargetVolume(incoming));
      }
      const expectedPos =
        prevFadeKind === "hook_out"
          ? Math.max(0, incoming.hook_start_sec - completedHalfFade) + this.fadeDurationSec
          : incoming.hook_start_sec;
      const actualPos = this.safeGetCurrentTime(incomingSlot?.player ?? null);
      const syncedPos = actualPos > 0 ? actualPos : expectedPos;
      this.trackLoadStartedAtMs = this.clock.now();
      this.lastRawYtTime = syncedPos;
      this.clockAnchorPosSec = syncedPos;
    }

    this.syncPoolAssignments();
    this.emit();
  }

  private advanceTrackCursor(): void {
    this.index += 1;
    this.playFull = false;
    this.autoFullFromSeek = false;
    this.lastRawYtTime = null;
    this.lastEmittedPosSec = -1;
    this.clockAnchorPosSec = 0;
    this.clockAnchorAtMs = this.clock.now();
    this.pendingFadeSec = null;
  }

  private finishSet(): void {
    this.cleanupTimers();
    for (const slot of this.slots) {
      this.safePause(slot.player);
    }
    this.state = "ended";
    this.paused = false;
    this.agentLine = agentSetFinished();
    this.emit();
  }

  private getEffectiveOutSec(track: QueueSongItem): number {
    if (!this.playFull) {
      return track.hook_end_sec;
    }
    const playerDur = this.safeGetDuration(this.activePlayer()) || track.duration_sec;
    return Math.max(track.hook_start_sec + 1, playerDur - PLAY_FULL_END_MARGIN_SEC);
  }

  private switchDirectlyOnActiveDeck(): void {
    const prev = this.currentTrack();
    const next = this.nextTrack();
    const nextSlot = this.nextSlot();
    if (nextSlot?.player) {
      this.safeMute(nextSlot.player);
      this.safeSetVolume(nextSlot.player, 0);
      this.safeStop(nextSlot.player);
      this.safePause(nextSlot.player);
    }
    if (!next) {
      this.finishSet();
      return;
    }

    if (prev && this.pendingFadeKind !== "skip") {
      this.recordPlayed(prev.id);
      this.onEvent?.({
        songId: prev.id,
        event: this.playFull ? "full" : "hook_out",
        atSec: this.getEffectiveOutSec(prev),
      });
    }

    this.advanceTrackCursor();
    this.state = "playing";
    this.trackLoadStartedAtMs = this.clock.now();
    this.lastRawYtTime = next.hook_start_sec;
    this.clockAnchorPosSec = next.hook_start_sec;
    this.clockAnchorAtMs = this.clock.now();
    this.agentLine =
      this.pendingFadeKind === "skip"
        ? agentSkip(prev?.title ?? "", next.title)
        : agentOpening(next.title, next.hook_start_sec);

    const activeSlot = this.activeSlot();
    if (activeSlot) {
      activeSlot.song = next;
    }
    if (nextSlot) {
      nextSlot.song = null;
      nextSlot.buffered = false;
    }
    const activePlayer = this.activePlayer();
    if (activePlayer) {
      this.syncActiveAudio(activePlayer, this.getTargetVolume(next));
      this.safeLoadVideo(activePlayer, next.youtube_id, next.hook_start_sec);
    }
    this.onEvent?.({ songId: next.id, event: "start", atSec: next.hook_start_sec });
    this.syncPoolAssignments();
    this.emit();
  }

  private getActivePosition(): number {
    const track = this.currentTrack();
    const activeSlot = this.activeSlot();
    const player = activeSlot?.player ?? null;
    if (!track || !player) return 0;

    if (this.optimisticSeek && this.optimisticSeek.songId === track.id) {
      const rawDuringSeek = this.safeGetCurrentTime(player);
      const diffFromTarget = Math.abs(rawDuringSeek - this.optimisticSeek.sec);
      const ytCaughtUp =
        diffFromTarget <= 1.5 && Math.abs(rawDuringSeek - (this.lastRawYtTime ?? -999)) > 0.001;
      if (ytCaughtUp || this.clock.now() >= this.optimisticSeek.expiresAtMs) {
        this.optimisticSeek = null;
      } else {
        return this.optimisticSeek.sec;
      }
    }
    if (this.optimisticSeek && this.optimisticSeek.songId !== track.id) {
      this.optimisticSeek = null;
    }

    const rawYt = this.safeGetCurrentTime(player);
    const maxDuration = Math.max(
      track.duration_sec,
      this.safeGetDuration(player) || track.duration_sec,
    );
    const withinZeroGrace =
      rawYt === 0 &&
      track.hook_start_sec > 2 &&
      this.clock.now() - this.trackLoadStartedAtMs < 2000;

    if (
      !withinZeroGrace &&
      (this.lastRawYtTime === null || Math.abs(rawYt - this.lastRawYtTime) > 0.001)
    ) {
      this.lastRawYtTime = rawYt;
      this.clockAnchorPosSec = rawYt;
      this.clockAnchorAtMs = this.clock.now();
      return Math.max(0, rawYt);
    }

    const ytState = activeSlot?.ready ? this.safeGetPlayerState(player) : undefined;
    const ytIsBufferingOrStopped =
      ytState === YT_STATES.PAUSED ||
      ytState === YT_STATES.BUFFERING ||
      ytState === YT_STATES.UNSTARTED ||
      ytState === YT_STATES.CUED;
    const isActuallyPlaying =
      !this.paused &&
      !ytIsBufferingOrStopped &&
      (this.state === "playing" ||
        this.state === "holding" ||
        this.state === "mixing" ||
        (this.state === "opening" && ytState === YT_STATES.PLAYING));

    if (isActuallyPlaying) {
      const elapsedSec = Math.max(0, (this.clock.now() - this.clockAnchorAtMs) / 1000);
      return clamp(this.clockAnchorPosSec + elapsedSec, 0, maxDuration);
    }

    return Math.max(0, withinZeroGrace ? this.clockAnchorPosSec : rawYt);
  }

  private getTargetVolume(song: QueueSongItem | null = this.currentTrack()): number {
    if (!this.normalizeLoudness) {
      return this.masterVolume;
    }
    return computeNormalizedTrackVolume(this.masterVolume, song, this.setVibes);
  }

  private syncActiveAudio(player: YTPlayerLike, volume: number): void {
    const vol = clamp(volume, 0, 100);
    if (vol === 0) {
      this.safeMute(player);
      this.safeSetVolume(player, 0);
      return;
    }
    if (!this.needsAudioUnlock) {
      this.safeUnMute(player);
    }
    this.safeSetVolume(player, vol);
  }

  private safeMute(player: YTPlayerLike | null): void {
    try {
      player?.mute?.();
    } catch {
      // Ignore YT bridge error before ready
    }
  }

  private safeUnMute(player: YTPlayerLike | null): void {
    try {
      player?.unMute?.();
    } catch {
      // Ignore YT bridge error before ready
    }
  }

  private safeSetVolume(player: YTPlayerLike | null, volume: number): void {
    try {
      player?.setVolume?.(volume);
    } catch {
      // Ignore YT bridge error before ready
    }
  }

  private safeSetLowQuality(player: YTPlayerLike | null): void {
    try {
      player?.setPlaybackQuality?.("small");
    } catch {
      // Ignore unsupported quality hint
    }
  }

  private safePlay(player: YTPlayerLike | null): void {
    try {
      player?.playVideo?.();
    } catch {
      // Ignore YT bridge error before ready
    }
  }

  private safePause(player: YTPlayerLike | null): void {
    try {
      player?.pauseVideo?.();
    } catch {
      // Ignore YT bridge error before ready
    }
  }

  private safeStop(player: YTPlayerLike | null): void {
    try {
      player?.stopVideo?.();
    } catch {
      // Ignore YT bridge error before ready
    }
  }

  private safeSeekTo(player: YTPlayerLike | null, sec: number): void {
    try {
      player?.seekTo?.(sec, true);
    } catch {
      // Ignore YT bridge error before ready
    }
  }

  private safeLoadVideo(player: YTPlayerLike | null, videoId: string, startSeconds: number): void {
    try {
      player?.loadVideoById?.({ videoId, startSeconds });
    } catch {
      // Ignore YT bridge error before ready
    }
  }

  private safeGetPlayerState(player: YTPlayerLike | null): number | undefined {
    try {
      return player?.getPlayerState?.();
    } catch {
      return undefined;
    }
  }

  private safeIsMuted(player: YTPlayerLike | null): boolean | undefined {
    try {
      return player?.isMuted?.();
    } catch {
      return undefined;
    }
  }

  private safeGetCurrentTime(player: YTPlayerLike | null): number {
    if (!player || typeof player.getCurrentTime !== "function") return 0;
    try {
      const val = player.getCurrentTime();
      return typeof val === "number" && Number.isFinite(val) ? val : 0;
    } catch {
      return 0;
    }
  }

  private safeGetDuration(player: YTPlayerLike | null): number {
    if (!player || typeof player.getDuration !== "function") return 0;
    try {
      const val = player.getDuration();
      return typeof val === "number" && Number.isFinite(val) ? val : 0;
    } catch {
      return 0;
    }
  }

  private getTimeToOut(): number | null {
    const track = this.currentTrack();
    const player = this.activePlayer();
    if (!track || !player) return null;
    const outSec = this.getEffectiveOutSec(track);
    return outSec - this.getActivePosition();
  }

  private currentTrack(): QueueSongItem | null {
    return this.queue[this.index] ?? null;
  }

  private nextTrack(): QueueSongItem | null {
    return this.queue[this.index + 1] ?? null;
  }

  private activeSlot(): DeckSlot | null {
    return this.slots[this.activeSlotIndex] ?? null;
  }

  private nextSlot(): DeckSlot | null {
    return this.nextSlotIndex !== null ? (this.slots[this.nextSlotIndex] ?? null) : null;
  }

  private activePlayer(): YTPlayerLike | null {
    return this.activeSlot()?.player ?? null;
  }

  private getSlotPlayer(slotIndex: number): YTPlayerLike | null {
    return this.slots[slotIndex]?.player ?? null;
  }

  private firstIdleSlotIndex(): number | null {
    const idle = this.slots.find((s) => s.slotIndex !== this.activeSlotIndex);
    return idle ? idle.slotIndex : null;
  }

  private isNextBuffered(): boolean {
    const next = this.nextTrack();
    const nextSlot = this.nextSlot();
    return Boolean(next && nextSlot && nextSlot.song?.id === next.id && nextSlot.buffered);
  }

  private otherDeck(deck: DeckKey): DeckKey {
    return deck === "A" ? "B" : "A";
  }

  private recordPlayed(songId: string): void {
    if (!this.played.includes(songId) && !this.skipped.includes(songId)) {
      this.played.push(songId);
    }
  }

  private recordSkipped(songId: string): void {
    if (!this.skipped.includes(songId)) {
      this.skipped.push(songId);
    }
  }

  private clearFadeTimer(): void {
    if (this.fadeTimerId !== null) {
      this.scheduler.clearInterval(this.fadeTimerId);
      this.fadeTimerId = null;
    }
  }

  private cleanupTimers(): void {
    if (this.tickTimerId !== null) {
      this.scheduler.clearInterval(this.tickTimerId);
      this.tickTimerId = null;
    }
    this.clearFadeTimer();
  }

  private destroyDecks(): void {
    for (const slot of this.slots) {
      try {
        slot.player?.destroy();
      } catch {
        // Ignore destroy errors during teardown
      }
      if (typeof slot.element !== "string") {
        slot.element.innerHTML = "";
      }
    }
    this.slots = [];
  }

  private getMixPhase(): MixPhase {
    if (this.state === "mixing") return "mixing";
    if (this.state === "holding") return "holding";
    if (this.isNextBuffered()) return "prefetch";
    return "idle";
  }

  private emitMix(signal: MixSignal): void {
    this.lastMixSignal = signal;
    for (const listener of this.mixListeners) {
      listener(signal);
    }
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    this.lastEmittedPosSec = snapshot.position;
    for (const listener of this.listeners) {
      listener(snapshot);
    }
    if (this.state !== "mixing") {
      this.emitMix({ mix: 0, out: 1, inn: 0, phase: this.getMixPhase() });
    }
  }
}
