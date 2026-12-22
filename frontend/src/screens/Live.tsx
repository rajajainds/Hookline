import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { endSessionDirect, flushQueuedSessionEvents, previewSetDirect } from "../api/sets";
import { useSongs } from "../api/songs";
import type { QueueSongItem, Song } from "../api/types";
import { AgentLine } from "../components/AgentLine";
import { EnergyBars } from "../components/EnergyBars";
import { HeartbeatLoader } from "../components/HeartbeatLoader";
import { IconPause, IconPlay, IconX } from "../components/Icons";
import { MarqueeText } from "../components/MarqueeText";
import { Modal } from "../components/Modal";
import { Stage } from "../components/Stage";
import { Timeline } from "../components/Timeline";
import { isConstrainedConnection, isNavigatorOffline } from "../engine/network";
import { fmtTime, parseTime } from "../engine/timeline";
import { useEngine } from "../hooks/useEngine";
import { useMixVars } from "../hooks/useMixVars";
import { useSessionStore } from "../store/useSession";
import { useWizardStore } from "../store/useWizard";

const ENERGY_LABELS = {
  warming_up: "Warming up",
  peak: "Peak",
  only_bangers: "Only bangers",
} as const;

function songToQueueItem(song: Song): QueueSongItem {
  return {
    id: song.id,
    youtube_id: song.youtube_id,
    title: song.title,
    artists: song.artists,
    hook_start_sec: song.hook_start_sec,
    hook_end_sec: song.hook_end_sec,
    duration_sec: song.duration_sec,
    energy: song.energy,
    vibes: song.vibes,
  };
}

export function Live() {
  const navigate = useNavigate();
  const sessionId = useSessionStore((s) => s.sessionId);
  const config = useSessionStore((s) => s.config);
  const initialQueue = useSessionStore((s) => s.queue);
  const setWizardStep = useWizardStore((s) => s.setStep);

  const crossfadeSec = 4;
  const volume = 80;

  const liveStageRef = useRef<HTMLDivElement>(null);
  const splitRef = useRef<HTMLDivElement>(null);
  const leftAnchorRef = useRef<HTMLDivElement>(null);
  const rightAnchorRef = useRef<HTMLDivElement>(null);
  const slot0Ref = useRef<HTMLDivElement>(null);
  const slot1Ref = useRef<HTMLDivElement>(null);
  const slot2Ref = useRef<HTMLDivElement>(null);
  const slot3Ref = useRef<HTMLDivElement>(null);
  const slot4Ref = useRef<HTMLDivElement>(null);
  const deckPoolRefs = useMemo(() => [slot0Ref, slot1Ref, slot2Ref, slot3Ref, slot4Ref], []);
  const playNextInputRef = useRef<HTMLInputElement>(null);

  const { engine, snapshot, loadError } = useEngine({
    sessionId,
    queue: initialQueue,
    deckARef: slot0Ref,
    deckBRef: slot1Ref,
    deckPoolRefs,
    crossfadeSec,
    volume,
    setVibes: config?.vibes,
  });

  const { phase: mixPhase, rearSwapped } = useMixVars(
    engine.current,
    liveStageRef,
    snapshot.activeDeck,
    snapshot.track?.id ?? snapshot.index,
  );

  // Measure left & right slot anchor boxes so persistent Deck A / B tiles orbit between exact pixel coordinates
  useEffect(() => {
    const splitEl = splitRef.current;
    const leftEl = leftAnchorRef.current;
    const rightEl = rightAnchorRef.current;
    if (!splitEl || !leftEl || !rightEl) return;

    const updateOrbitGeometry = () => {
      const splitRect = splitEl.getBoundingClientRect();
      const leftRect = leftEl.getBoundingClientRect();
      const rightRect = rightEl.getBoundingClientRect();
      const liveX = leftRect.left - splitRect.left;
      const liveY = leftRect.top - splitRect.top;
      const dx = rightRect.left - leftRect.left;
      const dy = rightRect.top - leftRect.top;
      const hasSplit = dx > 40 && leftRect.width > 40 && rightRect.width > 40;

      if (hasSplit) {
        const cueScale = Math.max(0.42, Math.min(0.72, rightRect.width / leftRect.width));
        splitEl.style.setProperty("--live-x", `${liveX.toFixed(2)}px`);
        splitEl.style.setProperty("--live-y", `${liveY.toFixed(2)}px`);
        splitEl.style.setProperty("--deck-dx", `${dx.toFixed(2)}px`);
        splitEl.style.setProperty("--cue-dy", `${dy.toFixed(2)}px`);
        splitEl.style.setProperty("--spot-w", `${leftRect.width.toFixed(2)}px`);
        splitEl.style.setProperty("--cue-scale", cueScale.toFixed(4));
      } else {
        splitEl.style.setProperty("--live-x", `${liveX.toFixed(2)}px`);
        splitEl.style.setProperty("--live-y", `${liveY.toFixed(2)}px`);
        splitEl.style.setProperty("--deck-dx", "0px");
        splitEl.style.setProperty("--cue-dy", `${Math.max(0, dy).toFixed(2)}px`);
        splitEl.style.setProperty(
          "--spot-w",
          leftRect.width > 40 ? `${leftRect.width.toFixed(2)}px` : "100%",
        );
        splitEl.style.setProperty("--cue-scale", "1");
      }
    };

    updateOrbitGeometry();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateOrbitGeometry);
    ro.observe(splitEl);
    ro.observe(leftEl);
    ro.observe(rightEl);
    return () => ro.disconnect();
  }, []);

  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [playNextQuery, setPlayNextQuery] = useState("");
  const [jumpInput, setJumpInput] = useState("");
  const [jumpError, setJumpError] = useState("");
  const [isOffline, setIsOffline] = useState(() => isNavigatorOffline());
  const topUpInFlightRef = useRef(false);
  const topUpExhaustedRef = useRef(false);
  const endedNavigatedRef = useRef(false);

  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => {
      setIsOffline(false);
      void flushQueuedSessionEvents();
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  const searchSongsQuery = useSongs({ q: playNextQuery || undefined, limit: 10 });

  useEffect(() => {
    if (!snapshot.needsAudioUnlock) return;
    const onUnlock = () => {
      engine.current?.unlockAudio();
    };
    window.addEventListener("pointerdown", onUnlock, { once: true });
    window.addEventListener("keydown", onUnlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onUnlock);
      window.removeEventListener("keydown", onUnlock);
    };
  }, [engine, snapshot.needsAudioUnlock]);

  useEffect(() => {
    const remaining = snapshot.queue.length - (snapshot.index + 1);
    if (
      !config ||
      snapshot.state === "idle" ||
      snapshot.state === "ended" ||
      remaining > 5 ||
      topUpInFlightRef.current ||
      topUpExhaustedRef.current
    ) {
      return;
    }
    topUpInFlightRef.current = true;
    const excludeIds = snapshot.queue.map((item) => item.id);
    void previewSetDirect({
      ...config,
      limit: isConstrainedConnection() ? 18 : 30,
      exclude_ids: excludeIds,
    })
      .then((res) => {
        const added = res.items.length > 0 ? (engine.current?.appendQueue(res.items) ?? 0) : 0;
        if (added === 0) {
          topUpExhaustedRef.current = true;
        }
      })
      .catch(() => undefined)
      .finally(() => {
        topUpInFlightRef.current = false;
      });
  }, [config, engine, snapshot.index, snapshot.queue, snapshot.queue.length, snapshot.state]);

  useEffect(() => {
    if (snapshot.state === "ended" && sessionId && !endedNavigatedRef.current) {
      endedNavigatedRef.current = true;
      void endSessionDirect(sessionId).catch(() => undefined);
      navigate(`/end/${sessionId}`);
    }
  }, [navigate, sessionId, snapshot.state]);

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null;
      return Boolean(
        el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT"),
      );
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) {
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        if (event.repeat) return;
        const currentEngine = engine.current;
        if (!currentEngine) return;
        if (currentEngine.getSnapshot().paused) {
          currentEngine.resume();
        } else {
          currentEngine.pause();
        }
      } else if (event.key.toLowerCase() === "s") {
        if (event.repeat) return;
        engine.current?.skip();
      } else if (event.key.toLowerCase() === "f") {
        if (event.repeat) return;
        engine.current?.togglePlayFull();
      } else if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        setQueueDrawerOpen(true);
        window.setTimeout(() => playNextInputRef.current?.focus(), 40);
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space" && !isTypingTarget(event.target)) {
        // Prevent focused native buttons (e.g. Skip / Play full / Pause) from re-triggering on keyup
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [engine]);

  const playedSongs = useMemo(() => {
    const byId = new Map<string, QueueSongItem>();
    for (const item of snapshot.queue) {
      byId.set(item.id, item);
    }
    return snapshot.played
      .map((id) => byId.get(id))
      .filter((item): item is QueueSongItem => Boolean(item));
  }, [snapshot.played, snapshot.queue]);

  const handleConfirmEnd = async () => {
    setConfirmEndOpen(false);
    endedNavigatedRef.current = true;
    engine.current?.stop();
    if (sessionId) {
      await endSessionDirect(sessionId).catch(() => undefined);
      navigate(`/end/${sessionId}`);
    } else {
      navigate("/");
    }
  };

  const handleChangeSetup = () => {
    engine.current?.stop();
    setWizardStep(1);
    navigate("/");
  };

  const currentTrack = snapshot.track ?? initialQueue[0] ?? null;
  const nextTrack = snapshot.next;
  const afterNextTrack = snapshot.queue[snapshot.index + 2] ?? null;

  if (!initialQueue.length || !currentTrack) {
    return (
      <Stage>
        <main className="hl-live-hud">
          <div className="hl-empty" style={{ margin: "auto" }}>
            <h1 className="hl-page-title">No active set</h1>
            <p className="hl-muted-text">Build a set in the wizard first.</p>
            <Link to="/" className="hl-primary-btn">
              Open Set Wizard
            </Link>
          </div>
        </main>
      </Stage>
    );
  }

  const handleJumpSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const sec = parseTime(jumpInput);
    if (sec === null) {
      setJumpError("Enter m:ss or seconds (e.g. 1:45)");
      return;
    }
    setJumpError("");
    engine.current?.seek(sec);
    setJumpInput("");
  };

  const isMixing = snapshot.state === "mixing" || mixPhase === "mixing";
  const isHolding = snapshot.state === "holding" || mixPhase === "holding";
  const isFirstSongStarting =
    (snapshot.state === "idle" || snapshot.state === "opening") &&
    !snapshot.needsAudioUnlock &&
    !loadError;
  const liveDeckKey = snapshot.activeDeck === "A" ? "a" : "b";
  const totalDuration = Math.max(
    snapshot.duration || currentTrack.duration_sec,
    snapshot.position,
    5,
  );
  const displayPos = Math.floor(Math.max(0, snapshot.position));

  const filterSummaryParts: string[] = [];
  if (config?.languages.length) filterSummaryParts.push(config.languages.join(" / "));
  if (config?.vibes.length) filterSummaryParts.push(config.vibes.join(" / "));
  if (config?.energy) filterSummaryParts.push(ENERGY_LABELS[config.energy]);
  if (config?.crowd) filterSummaryParts.push(config.crowd);

  return (
    <Stage ref={liveStageRef} liveDeck={liveDeckKey} phase={mixPhase} className="hl-stage--hud">
      {isFirstSongStarting && (
        <HeartbeatLoader
          testId="live-opening-loader"
          title={currentTrack.title}
          subtitle={snapshot.agentLine || `Dropping into Deck ${snapshot.activeDeck}...`}
        />
      )}
      <main className="hl-live-hud">
        {/* All 5 offscreen audio-only YT hosts stay mounted so Chrome never throttles audio */}
        <div className="hl-deck--preload" aria-hidden="true">
          {deckPoolRefs.map((hostRef, idx) => (
            <div key={idx} data-testid={`deck-preload-host-${idx}`} ref={hostRef} />
          ))}
        </div>

        {/* Zone 1: Compact Single-Row Top HUD */}
        <header className="hl-hud-topbar">
          <Link to="/" className="hl-brand" onClick={handleChangeSetup}>
            Hookline
          </Link>

          {filterSummaryParts.length > 0 && (
            <div className="hl-hud-filter-pill">
              <span className="hl-hud-filter-text">{filterSummaryParts.join(" · ")}</span>
              <button type="button" className="hl-hud-change-btn" onClick={handleChangeSetup}>
                Change
              </button>
            </div>
          )}

          <div className="hl-hud-right">
            <button
              type="button"
              className={
                snapshot.paused
                  ? "hl-hud-timer-pill hl-hud-timer-pill--paused"
                  : "hl-hud-timer-pill"
              }
              aria-label={snapshot.paused ? "Resume playback" : "Pause playback"}
              onClick={() => (snapshot.paused ? engine.current?.resume() : engine.current?.pause())}
            >
              {snapshot.paused ? <IconPlay size={14} /> : <IconPause size={14} />}
              <span className="hl-mono" data-testid="timeline-clock">
                {fmtTime(displayPos)} / {fmtTime(totalDuration)}
              </span>
            </button>
            <button
              type="button"
              className="hl-hud-close-btn"
              aria-label="End set"
              onClick={() => setConfirmEndOpen(true)}
            >
              <IconX size={16} />
            </button>
          </div>
        </header>

        {(snapshot.needsAudioUnlock || loadError || isOffline) && (
          <div className="hl-hud-banners">
            {isOffline && (
              <div className="hl-alert" role="alert">
                <span>Offline — Needs internet to play upcoming tracks.</span>
              </div>
            )}
            {snapshot.needsAudioUnlock && (
              <div className="hl-alert" role="alert">
                <span>Browser muted playback until interaction.</span>
                <button
                  type="button"
                  className="hl-primary-btn"
                  onClick={() => engine.current?.unlockAudio()}
                >
                  Enable sound
                </button>
              </div>
            )}
            {loadError && (
              <div className="hl-alert" role="alert">
                <span>{loadError}</span>
              </div>
            )}
          </div>
        )}

        {/* Zone 2: Persistent Deck A & Deck B Tiles Orbiting Back-and-Forth Without Remounting */}
        <section
          className={snapshot.paused ? "hl-hud-stage hl-hud-stage--paused" : "hl-hud-stage"}
          aria-label="Live decks"
        >
          <div className="hl-hud-stage-inner">
            <div ref={splitRef} className="hl-hud-split">
              {/* Left Column Anchor + Waveform */}
              <div className="hl-deck-spotlight">
                <div ref={leftAnchorRef} className="hl-slot-anchor--left" aria-hidden="true">
                  <div className="hl-deck-meta-row">
                    <span className="hl-card-eyebrow">Deck · Space</span>
                  </div>
                  <div className="hl-hud-track-title">Spacer</div>
                  <div className="hl-hud-track-artist">Spacer</div>
                </div>

                <div className="hl-deck-spotlight-wave">
                  {(["a", "b"] as const).map((wKey) => {
                    const isWaveLive = wKey === liveDeckKey;
                    const waveTrack = isWaveLive ? currentTrack : nextTrack;
                    if (!isWaveLive && !(isMixing && waveTrack)) {
                      return null;
                    }
                    const targetWaveTrack = waveTrack ?? currentTrack;
                    return (
                      <div
                        key={`wave-${wKey}`}
                        className={
                          isWaveLive
                            ? `hl-deck-wave-layer hl-deck-wave-layer--out hl-deck-accent--${wKey}`
                            : `hl-deck-wave-layer hl-deck-wave-layer--in hl-deck-accent--${wKey}`
                        }
                        aria-hidden={!isWaveLive || undefined}
                      >
                        <Timeline
                          youtubeId={targetWaveTrack.youtube_id}
                          durationSec={
                            isWaveLive ? totalDuration : Math.max(targetWaveTrack.duration_sec, 5)
                          }
                          positionSec={
                            isWaveLive ? snapshot.position : targetWaveTrack.hook_start_sec
                          }
                          hookStartSec={targetWaveTrack.hook_start_sec}
                          hookEndSec={targetWaveTrack.hook_end_sec}
                          variant="hero"
                          hideHeaderClock
                          decorative={!isWaveLive}
                          playFull={isWaveLive ? snapshot.playFull : false}
                          onSeek={
                            isWaveLive
                              ? (sec) => {
                                  engine.current?.unlockAudio();
                                  engine.current?.seek(sec);
                                }
                              : undefined
                          }
                        />
                      </div>
                    );
                  })}
                  {isMixing && nextTrack && (
                    <div className="hl-deck-wave-seam" aria-hidden="true" />
                  )}
                </div>
              </div>

              {/* Right Column Coordinate Anchor */}
              <div ref={rightAnchorRef} className="hl-slot-anchor--right" aria-hidden="true" />

              {/* Persistent Deck A & Deck B Tiles: stay mounted in place across A <-> B swaps */}
              {(["A", "B"] as const).map((deckId) => {
                const deckLower = deckId === "A" ? "a" : "b";
                const isLiveRole = deckId === snapshot.activeDeck;
                const showRearIncoming = isLiveRole && rearSwapped;
                const tileTrack = isLiveRole
                  ? showRearIncoming
                    ? afterNextTrack
                    : currentTrack
                  : nextTrack;
                const roleLabel = isLiveRole
                  ? nextTrack
                    ? showRearIncoming
                      ? `Deck ${deckId} cueing ${tileTrack?.title ?? "idle"}`
                      : `Deck ${deckId} live`
                    : `Deck ${deckId} live`
                  : nextTrack
                    ? `Deck ${deckId} cueing ${nextTrack.title}`
                    : `Deck ${deckId} idle`;

                return (
                  <div
                    key={`deck-tile-${deckId}`}
                    data-testid={`deck-${deckLower}`}
                    className={
                      isLiveRole
                        ? `hl-orbit-tile hl-orbit-tile--live hl-deck--live hl-deck-accent--${deckLower}`
                        : `hl-orbit-tile hl-orbit-tile--cue hl-deck--idle hl-deck-accent--${deckLower}`
                    }
                    role="region"
                    aria-label={roleLabel}
                  >
                    <div className="hl-deck-meta-row">
                      <span
                        className={
                          isLiveRole
                            ? showRearIncoming
                              ? "hl-card-eyebrow hl-card-eyebrow--rear-in"
                              : "hl-card-eyebrow"
                            : "hl-card-eyebrow hl-card-eyebrow--cue"
                        }
                      >
                        <span
                          className={
                            isLiveRole
                              ? showRearIncoming
                                ? "hl-card-dot"
                                : "hl-card-dot hl-card-dot--solid"
                              : "hl-card-dot hl-card-dot--cue"
                          }
                          aria-hidden="true"
                        >
                          <span className="hl-card-dot-fill" />
                        </span>
                        {isLiveRole ? (
                          showRearIncoming ? (
                            <span>Deck {deckId} · {tileTrack ? "Cueing" : "Idle"}</span>
                          ) : (
                            <span className="hl-card-eyebrow-sizer">
                              <span>Deck {deckId} · Live</span>
                            </span>
                          )
                        ) : (
                          <>
                            <span>Deck {deckId}</span>
                            <span aria-hidden="true">·</span>
                            <span className="hl-card-status-stack">
                              <span className="hl-card-status hl-card-status--idle">
                                {nextTrack ? "Cueing" : "Idle"}
                              </span>
                              <span
                                className="hl-card-status hl-card-status--live"
                                aria-hidden="true"
                              >
                                Live
                              </span>
                            </span>
                          </>
                        )}
                      </span>

                      {isLiveRole
                        ? !showRearIncoming && <EnergyBars energy={currentTrack.energy} />
                        : nextTrack && (
                            <div className="hl-cue-energy-reveal">
                              <EnergyBars energy={nextTrack.energy} />
                            </div>
                          )}
                    </div>

                    <div className="hl-audio-faceplate-clean hl-audio-faceplate">
                      <div
                        className="hl-hud-track-title"
                        role={isLiveRole ? "heading" : undefined}
                        aria-level={isLiveRole ? 1 : undefined}
                      >
                        <MarqueeText text={tileTrack?.title ?? "End of queue"} />
                      </div>
                      {tileTrack && tileTrack.artists.length > 0 && (
                        <p className="hl-hud-track-artist">
                          <MarqueeText text={tileTrack.artists.join(", ")} />
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Traveling Left->Right Wave Transition Visual sitting directly on the Agent divider */}
            <div
              className={
                isMixing
                  ? "hl-wave-bridge hl-wave-bridge--mixing"
                  : isHolding
                    ? "hl-wave-bridge hl-wave-bridge--holding"
                    : "hl-wave-bridge"
              }
              aria-hidden="true"
            >
              <div className="hl-wave-track">
                <div className="hl-wave-sweep" />
              </div>
            </div>
          </div>

          {snapshot.paused && (
            <button
              type="button"
              className="hl-pause-overlay"
              aria-label="Paused. Tap or press Space to resume playback"
              onClick={() => engine.current?.resume()}
            >
              <span className="hl-pause-wordmark">PAUSED</span>
              <span className="hl-pause-caption hl-mono">
                AT {fmtTime(displayPos)} · SPACE OR TAP TO RESUME
              </span>
            </button>
          )}
        </section>

        {/* Zone 3: Open Agent & Queue Control Strip */}
        <section className="hl-hud-agent-strip" aria-label="Agent and queue controls">
          <div className="hl-hud-agent-left">
            <AgentLine message={snapshot.agentLine} />
          </div>
          <div className="hl-hud-agent-actions">
            <button
              type="button"
              className="hl-hud-mini-pill"
              disabled={!nextTrack || snapshot.state === "mixing"}
              onClick={() => engine.current?.removeNext()}
            >
              × Remove next
            </button>
            <button
              type="button"
              className="hl-hud-mini-pill hl-hud-mini-pill--accent"
              onClick={() => setQueueDrawerOpen(true)}
            >
              + Play next
            </button>
          </div>
        </section>

        {/* Zone 4: Twin 50/50 Bottom Hero Bar (or Full-Width Resume when Paused) */}
        <footer className="hl-hud-bottom-bar">
          {snapshot.paused ? (
            <button
              type="button"
              className="hl-primary-btn hl-hud-resume-btn"
              onClick={() => engine.current?.resume()}
            >
              <IconPlay size={18} />
              <span>Resume</span>
            </button>
          ) : (
            <div className="hl-hud-twin-actions">
              <button
                type="button"
                className="hl-primary-btn hl-hud-hero-btn hl-btn-skip"
                disabled={snapshot.state === "ended"}
                onClick={() => engine.current?.skip()}
              >
                Skip
              </button>
              <button
                type="button"
                className={
                  snapshot.playFull
                    ? "hl-secondary-btn hl-hud-hero-btn hl-btn--active"
                    : "hl-secondary-btn hl-hud-hero-btn"
                }
                aria-pressed={snapshot.playFull}
                onClick={() => engine.current?.togglePlayFull()}
              >
                {snapshot.playFull ? "Playing full" : "Play full"}
              </button>
            </div>
          )}
        </footer>

        {/* Slide-Over Queue, Jump & Played Tonight Drawer (keeps Live HUD zero-scroll) */}
        <Modal
          open={queueDrawerOpen}
          title="Queue next & jump"
          onClose={() => setQueueDrawerOpen(false)}
        >
          <div className="hl-form">
            <div className="hl-field">
              <label htmlFor="play-next-search">Search library to play next</label>
              <input
                id="play-next-search"
                ref={playNextInputRef}
                type="search"
                placeholder="Song or artist..."
                value={playNextQuery}
                onChange={(e) => setPlayNextQuery(e.target.value)}
              />
            </div>
            {playNextQuery.trim() && (
              <div className="hl-song-list">
                {(searchSongsQuery.data?.items ?? []).map((song) => (
                  <div key={song.id} className="hl-song-row">
                    <div className="hl-song-main">
                      <p className="hl-song-title">
                        <MarqueeText text={song.title} />
                      </p>
                      <p className="hl-song-meta">
                        <MarqueeText text={song.artists.join(", ")} />
                      </p>
                    </div>
                    <div className="hl-song-actions">
                      <button
                        type="button"
                        className="hl-secondary-btn"
                        onClick={() => {
                          engine.current?.insertNext(songToQueueItem(song));
                          setPlayNextQuery("");
                          setQueueDrawerOpen(false);
                        }}
                      >
                        Play next
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="hl-field">
              <span>Quick seek &amp; timestamp jump</span>
              <div className="hl-seek-bar" style={{ marginTop: 0 }}>
                <button
                  type="button"
                  className="hl-secondary-btn"
                  disabled={snapshot.state === "mixing"}
                  onClick={() => engine.current?.seek(Math.max(0, snapshot.position - 10))}
                >
                  -10s
                </button>
                <button
                  type="button"
                  className="hl-secondary-btn"
                  disabled={snapshot.state === "mixing"}
                  onClick={() => engine.current?.seek(currentTrack.hook_start_sec)}
                >
                  Hook IN ({fmtTime(currentTrack.hook_start_sec)})
                </button>
                <button
                  type="button"
                  className="hl-secondary-btn"
                  disabled={snapshot.state === "mixing"}
                  onClick={() => engine.current?.seek(snapshot.position + 10)}
                >
                  +10s
                </button>
                <form className="hl-inline-row" onSubmit={handleJumpSubmit}>
                  <label htmlFor="jump-timestamp-input" className="hl-sr-only">
                    Jump to timestamp
                  </label>
                  <input
                    id="jump-timestamp-input"
                    type="text"
                    className="hl-timestamp-input"
                    placeholder="Jump m:ss"
                    aria-label="Jump to timestamp"
                    value={jumpInput}
                    onChange={(e) => setJumpInput(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="hl-ghost-btn"
                    disabled={snapshot.state === "mixing"}
                  >
                    Go
                  </button>
                </form>
              </div>
              {jumpError && <span className="hl-error-text">{jumpError}</span>}
            </div>

            <div className="hl-field">
              <span>Played tonight ({playedSongs.length})</span>
              {playedSongs.length === 0 ? (
                <p className="hl-muted-text">Songs will appear here as they finish.</p>
              ) : (
                <div className="hl-song-list">
                  {playedSongs.map((song) => (
                    <div key={song.id} className="hl-song-row">
                      <div className="hl-song-main">
                        <p className="hl-song-title">
                          <MarqueeText text={song.title} />
                        </p>
                        <p className="hl-song-meta">
                          <MarqueeText text={song.artists.join(", ")} />
                        </p>
                      </div>
                      <div className="hl-song-actions">
                        <button
                          type="button"
                          className="hl-secondary-btn"
                          onClick={() => {
                            engine.current?.insertNext(song);
                            setQueueDrawerOpen(false);
                          }}
                        >
                          Play next
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Modal>

        <Modal open={confirmEndOpen} title="End this set?" onClose={() => setConfirmEndOpen(false)}>
          <p className="hl-muted-text">
            Playback will stop and take you to the set summary screen.
          </p>
          <div className="hl-modal-footer">
            <button type="button" className="hl-ghost-btn" onClick={() => setConfirmEndOpen(false)}>
              Keep playing
            </button>
            <button type="button" className="hl-primary-btn" onClick={handleConfirmEnd}>
              Confirm end set
            </button>
          </div>
        </Modal>
      </main>
    </Stage>
  );
}
