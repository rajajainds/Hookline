import { useEffect, useRef, useState } from "react";

import { useUpdateSongHook } from "../api/songs";
import type { Song } from "../api/types";
import { Modal } from "../components/Modal";
import { IconPause, IconPlay } from "../components/Icons";
import { Timeline } from "../components/Timeline";
import { loadYouTubeIframeAPI, type YTPlayerLike } from "../engine/ytLoader";

interface AdminHookModalProps {
  song: Song | null;
  onClose: () => void;
  onSaved?: (msg: string) => void;
}

export function AdminHookModal({ song, onClose, onSaved }: AdminHookModalProps) {
  const updateHook = useUpdateSongHook();
  const [hookStart, setHookStart] = useState(0);
  const [hookEnd, setHookEnd] = useState(60);
  const [position, setPosition] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const playerHostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerLike | null>(null);

  useEffect(() => {
    if (!song) return;
    setHookStart(song.hook_start_sec);
    setHookEnd(song.hook_end_sec);
    setPosition(song.hook_start_sec);
    setStatusMsg("");
  }, [song]);

  useEffect(() => {
    if (!song || !playerHostRef.current) return;
    let cancelled = false;
    let pollId: number | null = null;
    const host = playerHostRef.current;

    void loadYouTubeIframeAPI()
      .then((YT) => {
        if (cancelled || !playerHostRef.current) return;
        playerRef.current?.destroy();
        host.innerHTML = "";
        const slot = document.createElement("div");
        slot.className = "hl-deck-yt-slot";
        host.appendChild(slot);
        playerRef.current = new YT.Player(slot, {
          videoId: song.youtube_id,
          width: 240,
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
                  videoId: song.youtube_id,
                  startSeconds: song.hook_start_sec,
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
          const cur = playerRef.current?.getCurrentTime();
          if (typeof cur === "number" && Number.isFinite(cur)) {
            setPosition(cur);
          }
        }, 300);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
      if (pollId !== null) window.clearInterval(pollId);
      playerRef.current?.destroy();
      playerRef.current = null;
      host.innerHTML = "";
    };
  }, [song]);

  if (!song) return null;

  const handleDragHook = async (startSec: number, endSec: number, kind: "drag" | "click") => {
    setHookStart(startSec);
    setHookEnd(endSec);
    setPosition(startSec);
    playerRef.current?.seekTo(startSec, true);
    await updateHook.mutateAsync({
      id: song.id,
      start_sec: startSec,
      end_sec: endSec,
      kind,
    });
    const msg = `Updated hook for "${song.title}".`;
    setStatusMsg(msg);
    onSaved?.(msg);
  };

  return (
    <Modal open={Boolean(song)} title={`Edit hook: ${song.title}`} onClose={onClose}>
      <div className="hl-form">
        <p className="hl-muted-text">
          Drag the IN / OUT handles or click the timeline to adjust the hook (Admin only).
        </p>
        <div className="hl-inline-row">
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
          youtubeId={song.youtube_id}
          durationSec={song.duration_sec}
          positionSec={position}
          hookStartSec={hookStart}
          hookEndSec={hookEnd}
          onChangeHook={handleDragHook}
        />
        {statusMsg && (
          <p className="hl-muted-text" role="status">
            {statusMsg}
          </p>
        )}
        <div className="hl-inline-row">
          <button
            type="button"
            className="hl-secondary-btn"
            onClick={() => {
              const nextPos = Math.max(0, position - 10);
              setPosition(nextPos);
              playerRef.current?.seekTo(nextPos, true);
            }}
          >
            -10s
          </button>
          <button
            type="button"
            className="hl-secondary-btn"
            onClick={() => {
              const nextPos = Math.min(song.duration_sec, position + 10);
              setPosition(nextPos);
              playerRef.current?.seekTo(nextPos, true);
            }}
          >
            +10s
          </button>
          <button type="button" className="hl-primary-btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
