import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "./client";
import type { ArtistCount, LanguageCount, Vibe } from "./types";

export function useVibes(languages?: string[]) {
  const params = new URLSearchParams();
  for (const lang of languages ?? []) {
    if (lang.trim()) params.append("language", lang.trim());
  }
  const qs = params.toString();
  return useQuery({
    queryKey: ["vibes", languages ?? []],
    queryFn: () => apiFetch<{ items: Vibe[] }>(qs ? `/api/vibes?${qs}` : "/api/vibes"),
  });
}

export function useCreateVibe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { name: string }) =>
      apiFetch<Vibe>("/api/vibes", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["vibes"] });
    },
  });
}

export function useUpdateVibe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      apiFetch<Vibe>(`/api/vibes/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ name }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["vibes"] });
      void qc.invalidateQueries({ queryKey: ["songs"] });
    },
  });
}

export function useDeleteVibe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/api/vibes/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["vibes"] });
    },
  });
}

export function useLanguages() {
  return useQuery({
    queryKey: ["languages"],
    queryFn: () => apiFetch<{ items: LanguageCount[] }>("/api/languages"),
  });
}

export function useArtists(filters: { languages?: string[]; vibes?: string[]; q?: string } = {}) {
  const params = new URLSearchParams();
  for (const lang of filters.languages ?? []) {
    if (lang.trim()) params.append("language", lang.trim());
  }
  for (const vibe of filters.vibes ?? []) {
    if (vibe.trim()) params.append("vibe", vibe.trim());
  }
  if (filters.q?.trim()) {
    params.set("q", filters.q.trim());
  }
  const qs = params.toString();
  return useQuery({
    queryKey: ["artists", filters],
    queryFn: () => apiFetch<{ items: ArtistCount[] }>(qs ? `/api/artists?${qs}` : "/api/artists"),
  });
}
