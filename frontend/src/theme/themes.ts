export interface Theme {
  id: string;
  void: string;
  void2: string;
  surface: string;
  raised: string;
  line: string;
  edge: string;
  ink: string;
  muted: string;
  onColor: string;
  flare: string;
  flareHi: string;
  flareDeep: string;
  sun: string;
  wave: string;
  /* Semantic aliases */
  bg: string;
  fg: string;
  panel: string;
  accent: string;
  onAccent: string;
}

/**
 * Default Afterglow dark palette (Hookline UI Design Spec v1.1).
 */
export const DEFAULT_THEME: Theme = {
  id: "afterglow",
  void: "#0E0A1F",
  void2: "#1A1240",
  surface: "#181233",
  raised: "#221A47",
  line: "#33285F",
  edge: "#8A7CD8",
  ink: "#F7F3FF",
  muted: "#B3A8D8",
  onColor: "#1B0714",
  flare: "#FF4F8B",
  flareHi: "#FF93B7",
  flareDeep: "#B01E5B",
  sun: "#FFD23F",
  wave: "#35D8FF",
  bg: "#0E0A1F",
  fg: "#F7F3FF",
  panel: "#181233",
  accent: "#FF4F8B",
  onAccent: "#1B0714",
};
