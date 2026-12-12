import { create } from "zustand";

import type { QueueSongItem, WizardConfig } from "../api/types";

export interface SessionState {
  sessionId: string | null;
  setId: string | null;
  config: WizardConfig | null;
  queue: QueueSongItem[];
  setSession: (payload: {
    sessionId: string;
    setId?: string | null;
    config: WizardConfig;
    queue: QueueSongItem[];
  }) => void;
  appendToQueue: (songs: QueueSongItem[]) => void;
  clearSession: () => void;
}

export const useSessionStore = create<SessionState>((set) => ({
  sessionId: null,
  setId: null,
  config: null,
  queue: [],
  setSession: ({ sessionId, setId = null, config, queue }) =>
    set({ sessionId, setId, config, queue }),
  appendToQueue: (songs) =>
    set((state) => {
      const seen = new Set(state.queue.map((item) => item.id));
      const fresh = songs.filter((song) => !seen.has(song.id));
      return { queue: [...state.queue, ...fresh] };
    }),
  clearSession: () => set({ sessionId: null, setId: null, config: null, queue: [] }),
}));
