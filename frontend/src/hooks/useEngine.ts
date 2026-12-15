import { useEffect, useRef, useState, type RefObject } from "react";

import { apiFetch } from "../api/client";
import { logSessionEventFireAndForget } from "../api/sets";
import type { QueueSongItem } from "../api/types";
import { PlayerEngine, type EngineSnapshot } from "../engine/PlayerEngine";
import { loadYouTubeIframeAPI } from "../engine/ytLoader";

interface UseEngineOptions {
  sessionId: string | null;
  queue: QueueSongItem[];
  deckARef: RefObject<HTMLDivElement>;
  deckBRef: RefObject<HTMLDivElement>;
  deckPoolRefs?: Array<RefObject<HTMLDivElement>>;
  crossfadeSec: number;
  volume: number;
  setVibes?: string[];
}

const INITIAL_SNAPSHOT: EngineSnapshot = {
  state: "idle",
  activeDeck: "A",
  track: null,
  next: null,
  position: 0,
  duration: 0,
  playFull: false,
  paused: false,
  needsAudioUnlock: false,
  agentLine: "",
  queue: [],
  index: 0,
  played: [],
  skipped: [],
  deckSlots: [],
};

export function useEngine({
  sessionId,
  queue,
  deckARef,
  deckBRef,
  deckPoolRefs,
  crossfadeSec,
  volume,
  setVibes,
}: UseEngineOptions) {
  const engineRef = useRef<PlayerEngine | null>(null);
  const [snapshot, setSnapshot] = useState<EngineSnapshot>(INITIAL_SNAPSHOT);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!queue.length || !deckARef.current || !deckBRef.current) {
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    void loadYouTubeIframeAPI()
      .then((YT) => {
        if (cancelled || !deckARef.current || !deckBRef.current) return;
        const poolEls = deckPoolRefs
          ?.map((ref) => ref.current)
          .filter((el): el is HTMLDivElement => Boolean(el));
        const engine = new PlayerEngine({
          YT,
          deckAEl: deckARef.current,
          deckBEl: deckBRef.current,
          deckPoolEls: poolEls && poolEls.length >= 2 ? poolEls : undefined,
          onEvent: (rec) => {
            if (sessionId) {
              logSessionEventFireAndForget(sessionId, {
                song_id: rec.songId,
                event: rec.event,
                at_sec: rec.atSec,
              });
            }
          },
          onSongBlocked: (songId) => {
            void apiFetch(`/api/songs/${songId}/blocked`, {
              method: "POST",
              body: JSON.stringify({ blocked: true }),
            }).catch(() => undefined);
          },
        });
        engineRef.current = engine;
        unsubscribe = engine.subscribe((nextSnap) => {
          if (!cancelled) setSnapshot(nextSnap);
        });
        engine.start(queue, {
          crossfadeSec,
          volume,
          normalizeLoudness: true,
          setVibes,
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Failed to initialize YouTube player.");
        }
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
      engineRef.current?.stop();
      engineRef.current = null;
    };
    // Mount/start once per active session & non-empty queue; crossfade/volume sync via setters below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, queue.length > 0]);

  useEffect(() => {
    engineRef.current?.setCrossfadeSec(crossfadeSec);
  }, [crossfadeSec]);

  useEffect(() => {
    engineRef.current?.setMasterVolume(volume);
  }, [volume]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.requestAnimationFrame !== "function" ||
      snapshot.paused ||
      snapshot.state === "idle" ||
      snapshot.state === "ended"
    ) {
      return;
    }

    let rafId = 0;
    const step = () => {
      engineRef.current?.syncPosition();
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [snapshot.paused, snapshot.state]);

  return {
    engine: engineRef,
    snapshot,
    loadError,
  };
}
