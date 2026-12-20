import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useCreateSession, useSetPreview } from "../../api/sets";
import { useCreateRequest } from "../../api/songs";
import type { QueueSongItem, WizardConfig } from "../../api/types";
import { EnergyBars } from "../../components/EnergyBars";
import { HeartbeatLoader } from "../../components/HeartbeatLoader";
import { IconButton } from "../../components/IconButton";
import { IconGrip, IconX } from "../../components/Icons";
import { MarqueeText } from "../../components/MarqueeText";
import { isConstrainedConnection } from "../../engine/network";
import { fmtTime } from "../../engine/timeline";
import { loadYouTubeIframeAPI, type YTPlayerLike } from "../../engine/ytLoader";
import { useSessionStore } from "../../store/useSession";
import { useWizardStore } from "../../store/useWizard";

const ENERGY_LABELS = {
  warming_up: "Warming up",
  peak: "Peak",
  only_bangers: "Only bangers",
} as const;

export function TonightsSet() {
  const navigate = useNavigate();
  const languages = useWizardStore((s) => s.languages);
  const vibes = useWizardStore((s) => s.vibes);
  const artists = useWizardStore((s) => s.artists);
  const energy = useWizardStore((s) => s.energy);
  const crowd = useWizardStore((s) => s.crowd);
  const setStep = useWizardStore((s) => s.setStep);

  const summaryChips = [
    ...languages,
    ...vibes,
    ...(artists.length > 0 ? [`${artists.length} artist${artists.length > 1 ? "s" : ""}`] : []),
    ...(energy ? [ENERGY_LABELS[energy]] : []),
    ...(crowd ? [crowd] : []),
  ];

  const setSession = useSessionStore((s) => s.setSession);
  const previewMutation = useSetPreview();
  const createSession = useCreateSession();
  const createRequest = useCreateRequest();

  const [queue, setQueue] = useState<QueueSongItem[]>([]);
  const [totalCandidates, setTotalCandidates] = useState(0);
  const [previewReady, setPreviewReady] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const dragClientYRef = useRef<number | null>(null);
  const [reqTitle, setReqTitle] = useState("");
  const [reqArtist, setReqArtist] = useState("");
  const [reqUrl, setReqUrl] = useState("");
  const [reqSavedMsg, setReqSavedMsg] = useState("");
  const [startingFloor, setStartingFloor] = useState(false);
  const prewarmHostRef = useRef<HTMLDivElement | null>(null);
  const prewarmPlayersRef = useRef<YTPlayerLike[]>([]);

  const {
    mutateAsync: runPreview,
    isPending: previewLoading,
    isError: previewError,
  } = previewMutation;

  useEffect(() => {
    void loadYouTubeIframeAPI().catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    const previewLimit = isConstrainedConnection() ? 18 : 30;
    setPreviewReady(false);
    void runPreview({
      languages,
      vibes,
      artists,
      energy,
      crowd,
      limit: previewLimit,
      exclude_ids: [],
    })
      .then((res) => {
        if (!active) return;
        setQueue(res.items);
        setTotalCandidates(res.total_candidates);
        setPreviewReady(true);
      })
      .catch(() => {
        if (active) setPreviewReady(true);
      });
    return () => {
      active = false;
    };
  }, [runPreview, languages, vibes, artists, energy, crowd]);

  const prewarmCount = isConstrainedConnection() ? 2 : 5;
  const topPrewarmKey = queue
    .slice(0, prewarmCount)
    .map((item) => item.id)
    .join(",");

  useEffect(() => {
    const topSongs = queue.slice(0, prewarmCount);
    if (topSongs.length === 0 || !prewarmHostRef.current) return;
    let cancelled = false;
    const host = prewarmHostRef.current;

    const cleanupPrewarm = () => {
      for (const player of prewarmPlayersRef.current) {
        try {
          player.destroy();
        } catch {
          // Ignore teardown errors
        }
      }
      prewarmPlayersRef.current = [];
      host.innerHTML = "";
    };

    const timerId = window.setTimeout(() => {
      void loadYouTubeIframeAPI()
        .then((YT) => {
          if (cancelled) return;
          cleanupPrewarm();
          const origin =
            typeof window !== "undefined" ? window.location.origin : "http://localhost:5173";
          for (const song of topSongs) {
            const box = document.createElement("div");
            const slot = document.createElement("div");
            box.appendChild(slot);
            host.appendChild(box);
            const player = new YT.Player(slot, {
              videoId: song.youtube_id,
              width: 240,
              height: 220,
              playerVars: {
                controls: 0,
                mute: 1,
                rel: 0,
                playsinline: 1,
                start: Math.floor(song.hook_start_sec),
                origin,
              },
              events: {
                onReady: ({ target }) => {
                  try {
                    target.mute?.();
                    target.setVolume(0);
                    target.setPlaybackQuality?.("small");
                    target.loadVideoById({
                      videoId: song.youtube_id,
                      startSeconds: song.hook_start_sec,
                    });
                  } catch {
                    // Ignore transient YT prewarm error
                  }
                },
                onStateChange: ({ data, target }) => {
                  try {
                    target.mute?.();
                    target.setVolume(0);
                    if (data === 1) {
                      target.pauseVideo();
                    }
                  } catch {
                    // Ignore transient YT prewarm error
                  }
                },
              },
            });
            prewarmPlayersRef.current.push(player);
          }
        })
        .catch(() => undefined);
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      cleanupPrewarm();
    };
    // Keyed by top 5 song IDs so reordering updates pre-warmed tracks without re-creating mid-drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topPrewarmKey]);

  const handleRemove = (songId: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== songId));
  };

  useEffect(() => {
    if (dragIndex === null) {
      dragClientYRef.current = null;
      return;
    }

    const EDGE_ZONE_PX = 120;
    let rafId = 0;

    const stepScroll = () => {
      const y = dragClientYRef.current;
      if (y !== null && Number.isFinite(y)) {
        const vh = window.innerHeight || 720;
        if (y < EDGE_ZONE_PX) {
          const ratio = (EDGE_ZONE_PX - y) / EDGE_ZONE_PX;
          window.scrollBy(0, -Math.max(6, Math.round(ratio * 28)));
        } else if (y > vh - EDGE_ZONE_PX) {
          const ratio = (y - (vh - EDGE_ZONE_PX)) / EDGE_ZONE_PX;
          window.scrollBy(0, Math.max(6, Math.round(ratio * 28)));
        }
      }
      rafId = window.requestAnimationFrame(stepScroll);
    };

    const onWindowDragOver = (event: DragEvent) => {
      event.preventDefault();
      if (Number.isFinite(event.clientY) && event.clientY > 0) {
        dragClientYRef.current = event.clientY;
      }
    };

    const clearDrag = () => {
      dragClientYRef.current = null;
      setDragIndex(null);
      setDragOverIndex(null);
    };

    window.addEventListener("dragover", onWindowDragOver);
    window.addEventListener("dragend", clearDrag);
    window.addEventListener("drop", clearDrag);
    rafId = window.requestAnimationFrame(stepScroll);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("dragover", onWindowDragOver);
      window.removeEventListener("dragend", clearDrag);
      window.removeEventListener("drop", clearDrag);
    };
  }, [dragIndex]);

  const handleDrop = (targetIndex: number) => {
    if (dragIndex === null || dragIndex === targetIndex) {
      setDragIndex(null);
      setDragOverIndex(null);
      return;
    }
    setQueue((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIndex, 1);
      if (moved) {
        next.splice(targetIndex, 0, moved);
      }
      return next;
    });
    setDragIndex(null);
    setDragOverIndex(null);
  };

  const handleSendRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reqTitle.trim() || !reqUrl.trim()) return;
    await createRequest.mutateAsync({
      title_text: reqTitle.trim(),
      song_url: reqUrl.trim(),
      artist_text: reqArtist.trim() || undefined,
    });
    setReqTitle("");
    setReqArtist("");
    setReqUrl("");
    setReqSavedMsg("Request saved.");
  };

  const handleApproveAndPlay = async () => {
    if (queue.length === 0 || startingFloor) return;
    setStartingFloor(true);
    for (const player of prewarmPlayersRef.current) {
      try {
        player.destroy();
      } catch {
        // Ignore teardown errors
      }
    }
    prewarmPlayersRef.current = [];
    if (prewarmHostRef.current) {
      prewarmHostRef.current.innerHTML = "";
    }
    void loadYouTubeIframeAPI().catch(() => undefined);
    try {
      const AudioCtx = window.AudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        void ctx
          .resume()
          .then(() => ctx.close())
          .catch(() => undefined);
      }
    } catch {
      // Ignore AudioContext unavailable in headless/test environments
    }
    const config: WizardConfig = { languages, vibes, artists, energy, crowd };
    try {
      const session = await createSession.mutateAsync({
        song_ids: queue.map((item) => item.id),
        config: { ...config },
      });
      setSession({
        sessionId: session.id,
        config,
        queue,
      });
      navigate("/live");
    } catch {
      setStartingFloor(false);
    }
  };

  return (
    <section aria-labelledby="tonights-set-title" className="hl-wizard-step">
      <div className="hl-tonight-top">
        <div className="hl-page-head">
          <div>
            <p className="hl-eyebrow">Review queue</p>
            <h1 id="tonights-set-title" className="hl-title hl-title--display-l">
              Tonight&apos;s set
            </h1>
            <p className="hl-subtitle">
              {queue.length} queued
              {totalCandidates > queue.length
                ? ` · ${totalCandidates} matching · More keep coming all night`
                : ""}
            </p>
            {summaryChips.length > 0 && (
              <div
                className="hl-summary-inline hl-tonight-summary"
                aria-label="Selected set choices"
              >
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
        </div>

        <section
          className="hl-panel-card hl-panel-card--raised hl-request-card hl-request-card--compact"
          aria-labelledby="request-heading"
        >
          <div className="hl-request-head">
            <h2 id="request-heading" className="hl-request-title">
              Missing a song? Request it
            </h2>
            <p className="hl-request-sub">
              Drop a YouTube link and we&apos;ll review it for the library.
            </p>
          </div>
          <form className="hl-request-row hl-request-row--compact" onSubmit={handleSendRequest}>
            <div className="hl-request-compact-top">
              <input
                type="text"
                className="hl-input"
                aria-label="Requested song"
                placeholder="Song name"
                value={reqTitle}
                onChange={(e) => setReqTitle(e.target.value)}
                required
              />
              <input
                type="text"
                className="hl-input"
                aria-label="Requested artist"
                placeholder="Artist (optional)"
                value={reqArtist}
                onChange={(e) => setReqArtist(e.target.value)}
              />
            </div>
            <div className="hl-request-compact-actions">
              <input
                type="url"
                className="hl-input"
                aria-label="Requested song link"
                placeholder="Link to song (YouTube URL)"
                value={reqUrl}
                onChange={(e) => setReqUrl(e.target.value)}
                required
              />
              <button
                type="submit"
                className="hl-secondary-btn hl-request-send-btn"
                disabled={createRequest.isPending}
              >
                {createRequest.isPending ? "Sending..." : "Send"}
              </button>
            </div>
          </form>
          {reqSavedMsg && <p className="hl-muted-text">{reqSavedMsg}</p>}
        </section>
      </div>

      {previewError && (
        <div className="hl-alert" role="alert">
          <span>Could not build set preview.</span>
          <button
            type="button"
            className="hl-secondary-btn"
            onClick={() =>
              void runPreview({ languages, vibes, artists, energy, crowd, limit: 30 }).then(
                (res) => {
                  setQueue(res.items);
                  setTotalCandidates(res.total_candidates);
                },
              )
            }
          >
            Retry
          </button>
        </div>
      )}

      {previewLoading || (!previewReady && !previewError) ? (
        <div aria-busy="true" aria-label="Building Tonight's set">
          <p className="hl-muted-text" style={{ marginBottom: "var(--s4)" }}>
            Building Tonight&apos;s set...
          </p>
          <div className="hl-set-list" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="hl-song-row hl-song-row--skeleton">
                <div className="hl-skeleton-col">
                  <div className="hl-skeleton-line hl-skeleton-line--title" />
                  <div className="hl-skeleton-line hl-skeleton-line--meta" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : queue.length === 0 ? (
        <div className="hl-empty">
          <p>No songs matched those filters. Try changing your languages or vibes.</p>
        </div>
      ) : (
        <ol
          className="hl-set-list"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (dragOverIndex !== null) {
              handleDrop(dragOverIndex);
            }
          }}
        >
          {queue.map((item, idx) => (
            <li
              key={item.id}
              data-testid="tonights-set-row"
              className={[
                "hl-song-row",
                "hl-song-row--draggable",
                dragIndex === idx ? "hl-song-row--dragging" : "",
                dragOverIndex === idx && dragIndex !== idx ? "hl-song-row--drop-target" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              draggable
              onDragStart={(e) => {
                setDragIndex(idx);
                setDragOverIndex(idx);
                if (e.dataTransfer) {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", item.id);
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragOverIndex !== idx) {
                  setDragOverIndex(idx);
                }
                if (Number.isFinite(e.clientY) && e.clientY > 0) {
                  dragClientYRef.current = e.clientY;
                }
              }}
              onDrop={(e) => {
                e.stopPropagation();
                handleDrop(idx);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setDragOverIndex(null);
              }}
            >
              <span className="hl-drag-handle" aria-hidden="true">
                <IconGrip size={16} />
              </span>
              <span className="hl-queue-pos hl-mono">{idx + 1}.</span>
              <div className="hl-song-main">
                <div className="hl-song-title-line">
                  <h3 className="hl-song-title">
                    <MarqueeText text={item.title} />
                  </h3>
                  <EnergyBars energy={item.energy} />
                  <span className="hl-badge hl-badge--sun hl-mono">
                    {fmtTime(item.hook_start_sec)} to {fmtTime(item.hook_end_sec)}
                  </span>
                </div>
                <p className="hl-song-meta">
                  <MarqueeText text={item.artists.join(", ")} />
                </p>
              </div>
              <div className="hl-song-actions">
                <IconButton label="Remove" onClick={() => handleRemove(item.id)}>
                  <IconX size={16} />
                </IconButton>
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="hl-wizard-actions hl-wizard-actions--sticky">
        <button
          type="button"
          className="hl-primary-btn hl-btn--hero"
          disabled={queue.length === 0 || createSession.isPending || startingFloor}
          onClick={handleApproveAndPlay}
        >
          {startingFloor || createSession.isPending ? "Locking in..." : "Approve and play"}
        </button>
      </div>

      {startingFloor && (
        <HeartbeatLoader
          testId="approve-loading-overlay"
          title={queue[0]?.title ?? "Deck A"}
          subtitle="Cueing hook & warming next tracks..."
        />
      )}

      <div ref={prewarmHostRef} className="hl-deck--preload" aria-hidden="true" />
    </section>
  );
}
