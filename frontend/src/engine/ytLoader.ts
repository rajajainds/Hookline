export interface YTPlayerLike {
  loadVideoById(opts: { videoId: string; startSeconds?: number }): void;
  cueVideoById(videoId: string): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo?(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  setPlaybackQuality?(suggestedQuality: string): void;
  mute?(): void;
  unMute?(): void;
  isMuted?(): boolean;
  getPlayerState?(): number;
  getCurrentTime(): number;
  getDuration(): number;
  getVideoData(): { title?: string; author?: string; video_id?: string };
  destroy(): void;
}

export interface YTPlayerEvents {
  onReady?: (event: { target: YTPlayerLike }) => void;
  onStateChange?: (event: { data: number; target: YTPlayerLike }) => void;
  onError?: (event: { data: number; target: YTPlayerLike }) => void;
}

export interface YTPlayerOptions {
  videoId?: string;
  width?: number | string;
  height?: number | string;
  playerVars?: Record<string, unknown>;
  events?: YTPlayerEvents;
}

export interface YTNamespaceLike {
  Player: new (element: HTMLElement | string, options: YTPlayerOptions) => YTPlayerLike;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespaceLike;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytPromise: Promise<YTNamespaceLike> | null = null;

/**
 * Load https://www.youtube.com/iframe_api once and resolve the YT namespace.
 * Resolves immediately when window.YT (e.g., FakeYT in tests) is already present.
 */
export function loadYouTubeIframeAPI(): Promise<YTNamespaceLike> {
  if (typeof window !== "undefined" && window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytPromise) {
    return ytPromise;
  }

  ytPromise = new Promise<YTNamespaceLike>((resolve, reject) => {
    if (typeof document === "undefined") {
      reject(new Error("YouTube IFrame API requires a browser environment."));
      return;
    }

    const previousReady = window.onYouTubeIframeAPIReady;
    const timeoutId = window.setTimeout(() => {
      ytPromise = null;
      reject(new Error("YouTube player timed out after 8s. Check your connection."));
    }, 8000);

    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeoutId);
      previousReady?.();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error("YouTube IFrame API loaded without YT.Player."));
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src*="youtube.com/iframe_api"]',
    );
    if (!existingScript) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeoutId);
        ytPromise = null;
        reject(new Error("Failed to load YouTube IFrame API script."));
      };
      document.head.appendChild(script);
    }
  });

  return ytPromise;
}

/** Reset cached loader state (used by unit tests). */
export function resetYTLoaderForTests(): void {
  ytPromise = null;
}
