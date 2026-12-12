export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    fields: Record<string, string>;
  };
}

export interface AuthConfig {
  google_enabled: boolean;
  google_client_id: string | null;
  admin_configured: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  picture_url: string | null;
}

export interface AuthMeResponse {
  user: AuthUser | null;
  is_admin: boolean;
}

export interface Song {
  id: string;
  youtube_id: string;
  title: string;
  artists: string[];
  language: string;
  duration_sec: number;
  hook_start_sec: number;
  hook_end_sec: number;
  energy: 1 | 2 | 3;
  embeddable: boolean;
  is_blocked: boolean;
  needs_tuning: boolean;
  vibes: string[];
  created_at: string;
  updated_at: string;
}

export interface SongListResponse {
  items: Song[];
  total: number;
  limit: number;
  offset: number;
}

export interface SongCreatePayload {
  youtube_id: string;
  title: string;
  artists: string[];
  language: string;
  duration_sec: number;
  hook_start_sec: number;
  hook_end_sec: number;
  energy: 1 | 2 | 3;
  vibes: string[];
  embeddable?: boolean;
  needs_tuning?: boolean;
}

export type SongUpdatePayload = Partial<SongCreatePayload> & {
  is_blocked?: boolean;
};

export interface SongListFilters {
  q?: string;
  language?: string;
  vibe?: string;
  artist?: string;
  blocked?: boolean;
  needs_tuning?: boolean;
  limit?: number;
  offset?: number;
}

export interface Vibe {
  id: string;
  name: string;
  slug: string;
  is_builtin: boolean;
  theme: Record<string, string> | null;
  song_count: number;
}

export interface LanguageCount {
  language: string;
  song_count: number;
}

export interface ArtistCount {
  id: string;
  name: string;
  song_count: number;
}

export interface YouTubeResolveResponse {
  kind: "video" | "playlist";
  youtube_id: string | null;
  playlist_id: string | null;
  title: string | null;
  channel: string | null;
  duration_sec: number | null;
  embeddable: boolean | null;
  provider: "data_api" | "oembed" | "url_only";
}

export interface PlaylistImportResponse {
  imported: number;
  skipped: number;
  songs: Song[];
}

export type RequestStatus = "open" | "added" | "dismissed";

export interface SongRequestItem {
  id: string;
  title_text: string;
  artist_text: string | null;
  song_url: string | null;
  status: RequestStatus;
  created_at: string;
}

export interface SettingsPayload {
  crossfade_sec: number;
  volume: number;
  display_name: string;
}

export type EnergyMode = "only_bangers" | "peak" | "warming_up";
export type CrowdSize = "small" | "medium" | "20+";

export interface WizardConfig {
  languages: string[];
  vibes: string[];
  artists: string[];
  energy: EnergyMode;
  crowd: CrowdSize;
}

export interface QueueSongItem {
  id: string;
  youtube_id: string;
  title: string;
  artists: string[];
  hook_start_sec: number;
  hook_end_sec: number;
  duration_sec: number;
  energy: 1 | 2 | 3;
  vibes: string[];
}

export interface SetPreviewRequest extends WizardConfig {
  limit?: number;
  exclude_ids?: string[];
  seed?: number | null;
}

export interface SetPreviewResponse {
  items: QueueSongItem[];
  total_candidates: number;
}

export interface CustomHookOverride {
  hook_start_sec: number;
  hook_end_sec: number;
}

export interface SavedSetConfig extends Partial<WizardConfig> {
  source?: "curated" | "wizard";
  custom_hooks?: Record<string, CustomHookOverride>;
}

export interface SavedSetSummary {
  id: string;
  name: string;
  config: SavedSetConfig;
  song_count: number;
  created_at: string;
}

export interface SavedSetDetail {
  id: string;
  name: string;
  config: SavedSetConfig;
  created_at: string;
  items: QueueSongItem[];
}

export interface SessionResponse {
  id: string;
  set_id: string | null;
  config: Record<string, unknown>;
  started_at: string;
  ended_at: string | null;
}

export type PlayEventKind = "start" | "hook_out" | "skip" | "full" | "error" | "remove";

export interface SessionSummarySong {
  song_id: string;
  youtube_id: string | null;
  title: string;
  artists: string[];
  status: "played" | "skipped" | "removed" | "queued";
}

export interface SessionSummaryResponse {
  session_id: string;
  started_at: string;
  ended_at: string | null;
  played_count: number;
  skipped_count: number;
  items: SessionSummarySong[];
}
