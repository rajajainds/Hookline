import { useEffect, useState } from "react";

/**
 * Debounce rapid text input updates (UI-7) so typing 10 chars quickly
 * dispatches at most 1–2 API search requests.
 */
export function useDebouncedValue<T>(value: T, delayMs = 250): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    if (!value) {
      setDebounced(value);
      return;
    }
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
