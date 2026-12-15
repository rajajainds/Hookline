import type { QueueSongItem } from "../api/types";

const CALM_VIBES = new Set(["sad", "chill", "love"]);
const HIGH_VIBES = new Set(["party", "workout"]);

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Determine vibe target multiplier relative to masterVolume:
 * - Party/Workout/mixed default to 1.00x (e.g. 80% when masterVolume = 80)
 * - Calm/Sad/Chill/Love default to 0.925x (~74% when masterVolume = 80)
 */
export function getVibeGainMultiplier(vibes: string[]): number {
  if (vibes.length === 0) return 1.0;
  const lowered = vibes.map((v) => v.trim().toLowerCase());
  const hasHigh = lowered.some((v) => HIGH_VIBES.has(v));
  if (hasHigh) return 1.0;
  const hasCalm = lowered.some((v) => CALM_VIBES.has(v));
  return hasCalm ? 0.925 : 1.0;
}

/**
 * Compensate track energy mastering loudness so quiet (energy 1) and loud/compressed (energy 3)
 * tracks stay even within the same vibe instead of jumping or dropping volume.
 */
export function getEnergyTrimMultiplier(energy: number): number {
  if (energy <= 1) return 1.1;
  if (energy >= 3) return 0.9;
  return 1.0;
}

/**
 * Compute normalized target YouTube player volume (0..100) for a track given masterVolume and
 * optional active set vibes. Preserves 1.00x exact masterVolume for neutral Party/energy-2 tracks.
 */
export function computeNormalizedTrackVolume(
  masterVolume: number,
  song: Pick<QueueSongItem, "energy" | "vibes"> | null,
  setVibes: string[] = [],
): number {
  const base = clamp(masterVolume, 0, 100);
  if (base === 0 || !song) return Math.round(base);

  const effectiveVibes = setVibes.length > 0 ? setVibes : song.vibes;
  const vibeGain = getVibeGainMultiplier(effectiveVibes);
  const energyTrim = getEnergyTrimMultiplier(song.energy);
  return clamp(Math.round(base * vibeGain * energyTrim), 1, 100);
}
