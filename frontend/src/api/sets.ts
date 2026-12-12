import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiFetch } from "./client";
import type {
  PlayEventKind,
  SavedSetDetail,
  SavedSetSummary,
  SessionResponse,
  SessionSummaryResponse,
  SetPreviewRequest,
  SetPreviewResponse,
} from "./types";

export function useSetPreview() {
  return useMutation({
    mutationFn: (payload: SetPreviewRequest) =>
      apiFetch<SetPreviewResponse>("/api/sets/preview", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

export function previewSetDirect(payload: SetPreviewRequest): Promise<SetPreviewResponse> {
  return apiFetch<SetPreviewResponse>("/api/sets/preview", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function useSets(enabled = true) {
  return useQuery({
    queryKey: ["sets"],
    enabled,
    queryFn: () => apiFetch<{ items: SavedSetSummary[] }>("/api/sets"),
  });
}

export function useSetDetail(setId: string | null) {
  return useQuery({
    queryKey: ["sets", setId],
    enabled: Boolean(setId),
    queryFn: () => apiFetch<SavedSetDetail>(`/api/sets/${setId}`),
  });
}

export function useCreateSet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { name: string; config: Record<string, unknown>; song_ids: string[] }) =>
      apiFetch<SavedSetDetail>("/api/sets", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["sets"] });
    },
  });
}

export function useUpdateSet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: { name?: string; config?: Record<string, unknown>; song_ids?: string[] };
    }) =>
      apiFetch<SavedSetDetail>(`/api/sets/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["sets"] });
    },
  });
}

export function useDeleteSet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/api/sets/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["sets"] });
    },
  });
}

export function useCreateSession() {
  return useMutation({
    mutationFn: (payload: {
      set_id?: string | null;
      song_ids: string[];
      config: Record<string, unknown>;
    }) =>
      apiFetch<SessionResponse>("/api/sessions", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  });
}

interface QueuedPlayEvent {
  sessionId: string;
  payload: { song_id: string; event: PlayEventKind; at_sec?: number };
}

const MAX_EVENT_QUEUE = 200;
const eventQueue: QueuedPlayEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelayMs = 5000;
let flushing = false;

export async function flushQueuedSessionEvents(): Promise<void> {
  if (flushing || eventQueue.length === 0) return;
  flushing = true;
  try {
    while (eventQueue.length > 0) {
      const next = eventQueue[0];
      await apiFetch(`/api/sessions/${next.sessionId}/events`, {
        method: "POST",
        body: JSON.stringify(next.payload),
      });
      eventQueue.shift();
      retryDelayMs = 5000;
    }
  } catch {
    const jitter = Math.round(Math.random() * 400);
    const nextDelay = Math.min(30_000, Math.max(1000, retryDelayMs)) + jitter;
    retryDelayMs = Math.min(30_000, retryDelayMs === 5000 ? 1000 : retryDelayMs * 2);
    if (flushTimer === null) {
      flushTimer = setTimeout(() => {
        flushTimer = null;
        void flushQueuedSessionEvents();
      }, nextDelay);
    }
  } finally {
    flushing = false;
  }
}

export function logSessionEventFireAndForget(
  sessionId: string,
  payload: { song_id: string; event: PlayEventKind; at_sec?: number },
): void {
  if (eventQueue.length >= MAX_EVENT_QUEUE) {
    eventQueue.shift();
  }
  eventQueue.push({ sessionId, payload });
  if (flushTimer === null) {
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flushQueuedSessionEvents();
    }, 5000);
  }
}

export async function endSessionDirect(sessionId: string): Promise<SessionResponse> {
  await flushQueuedSessionEvents().catch(() => undefined);
  return apiFetch<SessionResponse>(`/api/sessions/${sessionId}/end`, {
    method: "POST",
  });
}

export function useSessionSummary(sessionId: string | null) {
  return useQuery({
    queryKey: ["session-summary", sessionId],
    enabled: Boolean(sessionId),
    queryFn: () => apiFetch<SessionSummaryResponse>(`/api/sessions/${sessionId}/summary`),
  });
}
