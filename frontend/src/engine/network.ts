interface NetworkInformationLike {
  effectiveType?: string;
  saveData?: boolean;
  downlink?: number;
}

function getConnection(): NetworkInformationLike | undefined {
  if (typeof navigator === "undefined") {
    return undefined;
  }
  return (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
}

/**
 * Detect slow or metered connections (2G/3G, Data Saver, or <1.5 Mbps downlink)
 * so prebuffering and API batches conserve bandwidth for immediate audio playback.
 */
export function isConstrainedConnection(): boolean {
  const conn = getConnection();
  if (!conn) {
    return false;
  }
  if (conn.saveData) {
    return true;
  }
  if (
    conn.effectiveType === "slow-2g" ||
    conn.effectiveType === "2g" ||
    conn.effectiveType === "3g"
  ) {
    return true;
  }
  if (typeof conn.downlink === "number" && conn.downlink > 0 && conn.downlink < 1.5) {
    return true;
  }
  return false;
}

/**
 * Adaptive prefetch lead time before OUT (LC-6):
 * 30s on 4g/unknown, 45s on 3g, 75s on 2g/save-data, +15s per recent hold (max 90s).
 */
export function prefetchLeadSec(recentHolds = 0): number {
  const conn = getConnection();
  const effectiveType = conn?.effectiveType ?? "";
  const saveData = Boolean(conn?.saveData);
  const base = saveData || /(^|-)2g$/.test(effectiveType) ? 75 : effectiveType === "3g" ? 45 : 30;
  return Math.min(90, base + 15 * Math.max(0, recentHolds));
}

export function isNavigatorOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}
