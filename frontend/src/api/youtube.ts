import { useMutation, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "./client";
import type { PlaylistImportResponse, YouTubeResolveResponse } from "./types";

export function useResolveYouTube() {
  return useMutation({
    mutationFn: (url: string) =>
      apiFetch<YouTubeResolveResponse>("/api/youtube/resolve", {
        method: "POST",
        body: JSON.stringify({ url }),
      }),
  });
}

export function useImportPlaylist() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { url: string; language: string; vibes: string[] }) =>
      apiFetch<PlaylistImportResponse>("/api/youtube/playlist-import", {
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
