import { create } from "zustand";

import type { CrowdSize, EnergyMode } from "../api/types";

export interface WizardState {
  step: 0 | 1 | 2 | 3 | 4 | 5;
  languages: string[];
  vibes: string[];
  artists: string[];
  energy: EnergyMode;
  crowd: CrowdSize;
  setStep: (step: 0 | 1 | 2 | 3 | 4 | 5) => void;
  toggleLanguage: (language: string) => void;
  toggleVibe: (vibe: string) => void;
  toggleArtist: (artist: string) => void;
  clearArtists: () => void;
  setEnergy: (energy: EnergyMode) => void;
  setCrowd: (crowd: CrowdSize) => void;
  reset: () => void;
}

function toggleItem(list: string[], item: string): string[] {
  return list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item];
}

export const useWizardStore = create<WizardState>((set) => ({
  step: 0,
  languages: [],
  vibes: [],
  artists: [],
  energy: "peak",
  crowd: "medium",
  setStep: (step) => set({ step }),
  toggleLanguage: (language) =>
    set((state) => ({ languages: toggleItem(state.languages, language) })),
  toggleVibe: (vibe) => set((state) => ({ vibes: toggleItem(state.vibes, vibe) })),
  toggleArtist: (artist) => set((state) => ({ artists: toggleItem(state.artists, artist) })),
  clearArtists: () => set({ artists: [] }),
  setEnergy: (energy) => set({ energy }),
  setCrowd: (crowd) => set({ crowd }),
  reset: () =>
    set({
      step: 0,
      languages: [],
      vibes: [],
      artists: [],
      energy: "peak",
      crowd: "medium",
    }),
}));
