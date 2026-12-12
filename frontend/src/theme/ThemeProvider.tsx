import { createContext, useContext, useLayoutEffect, type ReactNode } from "react";

import { DEFAULT_THEME, type Theme } from "./themes";

interface ThemeContextValue {
  theme: Theme;
}

const ThemeContext = createContext<ThemeContextValue>({ theme: DEFAULT_THEME });

interface ThemeProviderProps {
  theme?: Theme;
  children: ReactNode;
}

/**
 * Applies active theme tokens to :root CSS variables so palette swaps or
 * future vibe shifts stay declarative.
 */
export function ThemeProvider({ theme = DEFAULT_THEME, children }: ThemeProviderProps) {
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    root.setProperty("--void", theme.void);
    root.setProperty("--void-2", theme.void2);
    root.setProperty("--surface", theme.surface);
    root.setProperty("--raised", theme.raised);
    root.setProperty("--line", theme.line);
    root.setProperty("--edge", theme.edge);
    root.setProperty("--ink", theme.ink);
    root.setProperty("--muted", theme.muted);
    root.setProperty("--on-color", theme.onColor);
    root.setProperty("--flare", theme.flare);
    root.setProperty("--flare-hi", theme.flareHi);
    root.setProperty("--flare-deep", theme.flareDeep);
    root.setProperty("--sun", theme.sun);
    root.setProperty("--wave", theme.wave);
    root.setProperty("--bg", theme.bg);
    root.setProperty("--fg", theme.fg);
    root.setProperty("--panel", theme.panel);
    root.setProperty("--accent", theme.accent);
    root.setProperty("--on-accent", theme.onAccent);
  }, [theme]);

  return <ThemeContext.Provider value={{ theme }}>{children}</ThemeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
