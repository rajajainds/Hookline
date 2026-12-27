import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { useAuthMe } from "../api/auth";
import { useSongs, useUpdateSongHook } from "../api/songs";
import { AppShell } from "../components/AppShell";
import { IconPause, IconPlay } from "../components/Icons";
import { Timeline } from "../components/Timeline";
import { loadYouTubeIframeAPI, type YTPlayerLike } from "../engine/ytLoader";

export function Tune() {
  const authMe = useAuthMe();
  const isAdmin = authMe.data?.is_admin ?? false;
  const songsQuery = useSongs({ limit: 200 });
  const updateHook = useUpdateSongHook();
  const [index, setIndex] = useState(0);
  const [statusMsg, setStatusMsg] = useState("");
  const [position, setPosition] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerLike | null>(null);

  // FR-TUN-03: songs needing tuning come first
  const orderedSongs = useMemo(() => {
    const items = [...(songsQuery.data?.items ?? [])];
    items.sort((a, b) => Number(b.needs_tuning) - Number(a.needs_tuning));
    return items;
  }, [songsQuery.data]);

  const currentSong = orderedSongs[index] ?? null;

  useEffect(() => {
    if (!currentSong || !playerHostRef.current) return;
    let cancelled = false;
    let pollId: number | null = null;
    const host = playerHostRef.current;

    setPosition(currentSong.hook_start_sec);
    void loadYouTubeIframeAPI()
      .then((YT) => {
        if (cancelled || !playerHostRef.current) return;
        playerRef.current?.destroy();
        host.innerHTML = "";
        const slot = document.createElement("div");
        slot.className = "hl-deck-yt-slot";
        host.appendChild(slot);
        playerRef.current = new YT.Player(slot, {
          videoId: currentSong.youtube_id,
          width: 320,
          height: 200,
          playerVars: {
            controls: 1,
            rel: 0,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: ({ target }) => {
              if (!cancelled) {
                target.unMute?.();
                target.setPlaybackQuality?.("small");
                target.loadVideoById({
                  videoId: currentSong.youtube_id,
                  startSeconds: currentSong.hook_start_sec,
                });
              }
            },
            onStateChange: ({ data }) => {
              if (!cancelled) {
                setIsPlaying(data === 1);
              }
            },
          },
        });
        pollId = window.setInterval(() => {
          try {
            const cur = playerRef.current?.getCurrentTime();
            if (typeof cur === "number" && Number.isFinite(cur) && cur >= 0) {
              setPosition((prev) => (Math.abs(prev - cur) > 0.04 ? cur : prev));
            }
          } catch {
            // Ignore transient YT bridge errors
          }
        }, 50);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      if (pollId !== null) window.clearInterval(pollId);
      playerRef.current?.destroy();
      playerRef.current = null;
      host.innerHTML = "";
    };
  }, [currentSong?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const advance = () => {
    setIndex((prev) => (orderedSongs.length > 0 ? Math.min(orderedSongs.length - 1, prev + 1) : 0));
  };

  const handleVote = async (kind: "confirm" | "reject") => {
    if (!currentSong) return;
    await updateHook.mutateAsync({
      id: currentSong.id,
      start_sec: currentSong.hook_start_sec,
      end_sec: currentSong.hook_end_sec,
      kind,
    });
    setStatusMsg(kind === "confirm" ? "Confirmed hook." : "Marked for tuning.");
    advance();
  };

  const handleTimelineDrag = async (startSec: number, endSec: number, kind: "drag" | "click") => {
    if (!currentSong) return;
    playerRef.current?.seekTo(startSec, true);
    setPosition(startSec);
    await updateHook.mutateAsync({
      id: currentSong.id,
      start_sec: startSec,
      end_sec: endSec,
      kind,
    });
    setStatusMsg("Saved your hook.");
  };

  return (
    <AppShell>
      <div className="hl-page-head">
        <div>
          <p className="hl-eyebrow">Hook studio</p>
          <h1 className="hl-title hl-title--display-l">Help pick the best part</h1>
          <p className="hl-subtitle">
            {orderedSongs.length > 0
              ? `Song ${index + 1} of ${orderedSongs.length}`
              : "No songs in library"}
          </p>
        </div>
        <Link to="/library" className="hl-secondary-btn">
          Back to Library
        </Link>
      </div>

      {statusMsg && (
        <div className="hl-alert" role="status">
          <span>{statusMsg}</span>
        </div>
      )}

      {songsQuery.isError && (
        <div className="hl-alert" role="alert">
          <span>Could not load songs for tuning.</span>
          <button
            type="button"
            className="hl-secondary-btn"
            onClick={() => void songsQuery.refetch()}
          >
            Retry
          </button>
        </div>
      )}

      {songsQuery.isLoading ? (
        <p className="hl-muted-text">Loading songs...</p>
      ) : !currentSong ? (
        <div className="hl-empty">
          <p>Add songs in Library first to tune their hooks.</p>
        </div>
      ) : (
        <section className="hl-panel-card" aria-label="Hook tuning player">
          <div className="hl-song-title-line">
            <h2 className="hl-page-title">{currentSong.title}</h2>
            {currentSong.needs_tuning && (
              <span className="hl-badge hl-badge--sun">Needs tuning</span>
            )}
          </div>
          <p className="hl-muted-text" style={{ marginBottom: "var(--s4)" }}>
            {currentSong.artists.join(", ")}
          </p>

          <div className="hl-inline-row" style={{ marginBottom: "var(--s4)" }}>
            <button
              type="button"
              className="hl-secondary-btn"
              onClick={() => {
                if (isPlaying) {
                  playerRef.current?.pauseVideo();
                  setIsPlaying(false);
                } else {
                  playerRef.current?.unMute?.();
                  playerRef.current?.playVideo();
                  setIsPlaying(true);
                }
              }}
            >
              {isPlaying ? <IconPause size={14} /> : <IconPlay size={14} />}
              <span>{isPlaying ? "Pause audio" : "Play audio"}</span>
            </button>
            <span
              className={isPlaying ? "hl-eq-bars" : "hl-eq-bars hl-eq-bars--paused"}
              aria-hidden="true"
            >
              <span className="hl-eq-bar" />
              <span className="hl-eq-bar" />
              <span className="hl-eq-bar" />
            </span>
          </div>
          <div ref={playerHostRef} className="hl-deck--preload" aria-hidden="true" />

          <Timeline
            youtubeId={currentSong.youtube_id}
            durationSec={currentSong.duration_sec}
            positionSec={position}
            hookStartSec={currentSong.hook_start_sec}
            hookEndSec={currentSong.hook_end_sec}
            onChangeHook={isAdmin ? handleTimelineDrag : undefined}
            onSeek={
              !isAdmin
                ? (sec) => {
                    setPosition(sec);
                    playerRef.current?.seekTo(sec, true);
                  }
                : undefined
            }
          />

          {!isAdmin ? (
            <div className="hl-inline-row">
              <span className="hl-muted-text">
                Hooks can only be changed inside Admin management.
              </span>
              <Link to="/admin" className="hl-secondary-btn">
                Edit hooks in Admin Panel
              </Link>
            </div>
          ) : (
            <div className="hl-inline-row">
              <button
                type="button"
                className="hl-primary-btn"
                onClick={() => void handleVote("confirm")}
                disabled={updateHook.isPending}
              >
                Yes, keep hook
              </button>
              <button
                type="button"
                className="hl-secondary-btn"
                onClick={() => void handleVote("reject")}
                disabled={updateHook.isPending}
              >
                No, needs work
              </button>
              <button
                type="button"
                className="hl-ghost-btn"
                disabled={index === 0}
                onClick={() => setIndex((i) => Math.max(0, i - 1))}
              >
                Previous
              </button>
              <button
                type="button"
                className="hl-ghost-btn"
                disabled={index >= orderedSongs.length - 1}
                onClick={advance}
              >
                Next
              </button>
            </div>
          )}
        </section>
      )}
    </AppShell>
  );
}
