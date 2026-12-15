/** Format seconds into m:ss display clock. */
export function fmtTime(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/** Parse either m:ss or plain seconds into a non-negative number, or null if invalid. */
export function parseTime(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;

  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const val = Number(text);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  const match = text.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
  if (!match) return null;
  const mins = Number(match[1]);
  const secs = Number(match[2]);
  if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60) {
    return null;
  }
  return Math.round((mins * 60 + secs) * 100) / 100;
}

/** FR-LIB-04: start at 20% of duration, length 60s, end capped at duration - 5s. */
export function suggestDefaultHook(durationSec: number): { start: number; end: number } {
  if (durationSec <= 5) {
    return { start: 0, end: Math.max(0, durationSec) };
  }
  const capEnd = Math.max(5, durationSec - 5);
  let start = Math.round(durationSec * 0.2);
  const end = Math.min(start + 60, capEnd);
  if (end - start < 5) {
    start = Math.max(0, end - 5);
  }
  return { start, end };
}

/** Deterministic decorative bar heights (0.2..1.0) seeded from the YouTube video ID. */
export function seededBars(youtubeId: string, count = 64): number[] {
  let seed = 2166136261;
  for (let i = 0; i < youtubeId.length; i += 1) {
    seed ^= youtubeId.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i += 1) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const normalized = ((seed >>> 0) % 1000) / 1000;
    bars.push(0.2 + normalized * 0.8);
  }
  return bars;
}

/** Smooth tapered heartbeat / audio-envelope heights (0.1..1.0) with natural intro/outro tails. */
export function heartbeatBars(
  youtubeId: string,
  hookStartSec: number,
  hookEndSec: number,
  durationSec: number,
  count = 88,
): number[] {
  const safeDur = Math.max(5, durationSec);
  const hookIn = hookStartSec / safeDur;
  const hookOut = hookEndSec / safeDur;
  let seed = 2166136261;
  for (let i = 0; i < youtubeId.length; i += 1) {
    seed ^= youtubeId.charCodeAt(i);
    seed = Math.imul(seed, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i += 1) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const rand = ((seed >>> 0) % 1000) / 1000;
    const t = i / Math.max(1, count - 1);
    const envelope = Math.pow(Math.sin(t * Math.PI), 0.72);
    const heartbeat = 0.42 + 0.58 * Math.abs(Math.sin(i * 0.48 + (seed % 7)));
    const inHookBoost = t >= hookIn && t <= hookOut ? 1.16 : 0.92;
    const raw = envelope * heartbeat * (0.68 + rand * 0.32) * inHookBoost;
    bars.push(Math.max(0.08, Math.min(1, raw)));
  }
  return bars;
}
