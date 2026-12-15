import type { YTNamespaceLike, YTPlayerLike, YTPlayerOptions } from "./ytLoader";

export const FAKE_PLAYER_STATES = {
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export class FakeYTPlayer implements YTPlayerLike {
  readonly element: HTMLElement | string;
  readonly options: YTPlayerOptions;
  videoId = "";
  title = "";
  author = "";
  currentTime = 0;
  duration = 200;
  volume = 100;
  muted = false;
  state: number = FAKE_PLAYER_STATES.CUED;
  destroyed = false;
  autoEmitOnLoad = true;

  constructor(element: HTMLElement | string, options: YTPlayerOptions = {}) {
    this.element = element;
    this.options = options;
    if (options.videoId) {
      this.videoId = options.videoId;
    }
    queueMicrotask(() => {
      if (!this.destroyed) {
        this.options.events?.onReady?.({ target: this });
      }
    });
  }

  loadVideoById({ videoId, startSeconds = 0 }: { videoId: string; startSeconds?: number }): void {
    this.videoId = videoId;
    this.currentTime = startSeconds;
    if (this.autoEmitOnLoad) {
      this.triggerState(FAKE_PLAYER_STATES.PLAYING);
    }
  }

  cueVideoById(videoId: string): void {
    this.videoId = videoId;
    this.currentTime = 0;
    this.triggerState(FAKE_PLAYER_STATES.CUED);
  }

  playVideo(): void {
    this.triggerState(FAKE_PLAYER_STATES.PLAYING);
  }

  pauseVideo(): void {
    this.triggerState(FAKE_PLAYER_STATES.PAUSED);
  }

  stopVideo(): void {
    this.state = FAKE_PLAYER_STATES.CUED;
  }

  seekTo(seconds: number): void {
    this.currentTime = seconds;
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(100, Math.round(volume)));
  }

  mute(): void {
    this.muted = true;
  }

  unMute(): void {
    this.muted = false;
  }

  isMuted(): boolean {
    return this.muted;
  }

  getPlayerState(): number {
    return this.state;
  }

  getCurrentTime(): number {
    return this.currentTime;
  }

  getDuration(): number {
    return this.duration;
  }

  getVideoData(): { title?: string; author?: string; video_id?: string } {
    return {
      title: this.title || `Track ${this.videoId}`,
      author: this.author || "Fake Artist",
      video_id: this.videoId,
    };
  }

  destroy(): void {
    this.destroyed = true;
  }

  setCurrentTime(seconds: number): void {
    this.currentTime = seconds;
  }

  setDuration(seconds: number): void {
    this.duration = seconds;
  }

  setVideoData(data: { title?: string; author?: string }): void {
    if (data.title !== undefined) this.title = data.title;
    if (data.author !== undefined) this.author = data.author;
  }

  advance(seconds: number): void {
    if (this.state === FAKE_PLAYER_STATES.PLAYING) {
      this.currentTime += seconds;
      if (this.currentTime >= this.duration) {
        this.currentTime = this.duration;
        this.triggerState(FAKE_PLAYER_STATES.ENDED);
      }
    }
  }

  triggerState(state: number): void {
    this.state = state;
    this.options.events?.onStateChange?.({ data: state, target: this });
  }

  triggerError(code: number): void {
    this.options.events?.onError?.({ data: code, target: this });
  }
}

export class FakeYTNamespace implements YTNamespaceLike {
  readonly players: FakeYTPlayer[] = [];
  readonly PlayerState = FAKE_PLAYER_STATES;
  readonly Player: YTNamespaceLike["Player"];

  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const ns = this;
    this.Player = class extends FakeYTPlayer {
      constructor(element: HTMLElement | string, options: YTPlayerOptions = {}) {
        super(element, options);
        ns.players.push(this);
      }
    };
  }
}
