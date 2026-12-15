import { fmtTime } from "./timeline";

export function energySuffix(currentEnergy: number, nextEnergy: number): string {
  if (nextEnergy < currentEnergy) return "bringing it down";
  if (nextEnergy > currentEnergy) return "lifting it";
  return "holding the energy";
}

export function agentOpening(title: string, hookStartSec: number): string {
  return `Opening with ${title} at ${fmtTime(hookStartSec)}`;
}

export function agentHookOut(outSec: number, currentEnergy: number, nextEnergy: number): string {
  return `Cutting at ${fmtTime(outSec)}, ${energySuffix(currentEnergy, nextEnergy)}`;
}

export function agentCountdown(nextTitle: string, secondsLeft: number): string {
  return `Mixing into ${nextTitle} in ${secondsLeft}`;
}

export function agentSkip(currentTitle: string, nextTitle: string): string {
  return `Skipped ${currentTitle}, bringing in ${nextTitle}`;
}

export function agentPlayNext(title: string): string {
  return `Your pick: ${title} plays next`;
}

export function agentPlayFull(title: string): string {
  return `Letting ${title} play all the way through`;
}

export function agentHookMoved(startSec: number, endSec: number): string {
  return `Saved your hook: ${fmtTime(startSec)} to ${fmtTime(endSec)}`;
}

export function agentNextNotReady(): string {
  return "Next track is still loading, riding this one a little longer";
}

export function agentError(title: string): string {
  return `${title} won't play here (YouTube blocked it). Skipping it`;
}

export function agentLoadTimeout(title: string): string {
  return `${title} took too long to load. Skipping to next track`;
}

export function agentSetFinished(): string {
  return "That was the set";
}
