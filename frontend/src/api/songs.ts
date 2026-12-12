import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { apiFetch } from "./client";
import type {
  RequestStatus,
  Song,
  SongCreatePayload,
  SongListFilters,
  SongListResponse,
  SongRequestItem,
  SongUpdatePayload,
} from "./types";

function buildSongsQuery(filters: SongListFilters): string {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set("q", filters.q.trim());
  if (filters.language?.trim()) params.set("language", filters.language.trim());
  if (filters.vibe?.trim()) params.set("vibe", filters.vibe.trim());
  if (filters.artist?.trim()) params.set("artist", filters.artist.trim());
  if (filters.blocked !== undefined) params.set("blocked", String(filters.blocked));
  if (filters.needs_tuning !== undefined) params.set("needs_tuning", String(filters.needs_tuning));
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.offset !== undefined) params.set("offset", String(filters.offset));
  const qs = params.toString();
  return qs ? `/api/songs?${qs}` : "/api/songs";
}

export function useSongs(filters: SongListFilters = {}) {
  return useQuery({
    queryKey: ["songs", filters],
    queryFn: () => apiFetch<SongListResponse>(buildSongsQuery(filters)),
    placeholderData: keepPreviousData,
  });
}

export function useInfiniteSongs(filters: Omit<SongListFilters, "offset"> = {}, pageSize = 20) {
  return useInfiniteQuery({
    queryKey: ["songs-infinite", filters, pageSize],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      apiFetch<SongListResponse>(
        buildSongsQuery({
          ...filters,
          limit: pageSize,
          offset: pageParam,
        }),
      ),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.items.length, 0);
      return loaded < lastPage.total ? loaded : undefined;
    },
    placeholderData: keepPreviousData,
  });
}

export function useCreateSong() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: SongCreatePayload) =>
      apiFetch<Song>("/api/songs", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["songs"] });
      void qc.invalidateQueries({ queryKey: ["vibes"] });
      void qc.invalidateQueries({ queryKey: ["languages"] });
      void qc.invalidateQueries({ queryKey: ["artists"] });
    },
  });
}

export function useUpdateSong() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: SongUpdatePayload }) =>
      apiFetch<Song>(`/api/songs/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["songs"] });
      void qc.invalidateQueries({ queryKey: ["vibes"] });
      void qc.invalidateQueries({ queryKey: ["languages"] });
      void qc.invalidateQueries({ queryKey: ["artists"] });
    },
  });
}

export function useDeleteSong() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/api/songs/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["songs"] });
      void qc.invalidateQueries({ queryKey: ["vibes"] });
      void qc.invalidateQueries({ queryKey: ["languages"] });
      void qc.invalidateQueries({ queryKey: ["artists"] });
    },
  });
}

export function useSetSongBlocked() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, blocked }: { id: string; blocked: boolean }) =>
      apiFetch<Song>(`/api/songs/${id}/blocked`, {
        method: "POST",
        body: JSON.stringify({ blocked }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["songs"] });
      void qc.invalidateQueries({ queryKey: ["vibes"] });
      void qc.invalidateQueries({ queryKey: ["languages"] });
      void qc.invalidateQueries({ queryKey: ["artists"] });
    },
  });
}

export function useUpdateSongHook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      start_sec,
      end_sec,
      kind,
    }: {
      id: string;
      start_sec: number;
      end_sec: number;
      kind: "confirm" | "reject" | "drag" | "click";
    }) =>
      apiFetch<Song>(`/api/songs/${id}/hook`, {
        method: "POST",
        body: JSON.stringify({ start_sec, end_sec, kind }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["songs"] });
    },
  });
}

export function useRequests(status?: RequestStatus) {
  const query = status ? `?status=${status}` : "";
  return useQuery({
    queryKey: ["requests", status ?? "all"],
    queryFn: () => apiFetch<{ items: SongRequestItem[] }>(`/api/requests${query}`),
  });
}

export function useCreateRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { title_text: string; artist_text?: string; song_url?: string }) =>
      apiFetch<SongRequestItem>("/api/requests", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["requests"] });
    },
  });
}

export function useUpdateRequestStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: RequestStatus }) =>
      apiFetch<SongRequestItem>(`/api/requests/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["requests"] });
    },
  });
}

export function exportLibrary(): Promise<unknown> {
  return apiFetch<unknown>("/api/export");
}

export function useImportLibrary() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (bundle: unknown) =>
      apiFetch<{
        vibes_created: number;
        songs_created: number;
        songs_updated: number;
        sets_created: number;
      }>("/api/import", {
        method: "POST",
        body: JSON.stringify(bundle),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["songs"] });
      void qc.invalidateQueries({ queryKey: ["vibes"] });
      void qc.invalidateQueries({ queryKey: ["languages"] });
      void qc.invalidateQueries({ queryKey: ["artists"] });
      void qc.invalidateQueries({ queryKey: ["sets"] });
    },
  });
}
