import { describe, expect, it } from "vitest";

import tokensCss from "../theme/tokens.css?raw";

const sourceFiles = import.meta.glob<string>(["../**/*.ts", "../**/*.tsx", "../**/*.css"], {
  query: "?raw",
  import: "default",
  eager: true,
});

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.slice(1, 7);
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

const AFTERGLOW_TOKENS: Record<string, string> = {
  "--void": "#0E0A1F",
  "--void-2": "#1A1240",
  "--surface": "#181233",
  "--raised": "#221A47",
  "--line": "#33285F",
  "--edge": "#8A7CD8",
  "--ink": "#F7F3FF",
  "--muted": "#B3A8D8",
  "--on-color": "#1B0714",
  "--flare": "#FF4F8B",
  "--flare-hi": "#FF93B7",
  "--flare-deep": "#B01E5B",
  "--sun": "#FFD23F",
  "--wave": "#35D8FF",
};

describe("Afterglow theme tokens & contrast guardrails", () => {
  it("tokens.css declares every Appendix A token with its exact hex value", () => {
    for (const [token, hex] of Object.entries(AFTERGLOW_TOKENS)) {
      const pattern = new RegExp(`${token}:\\s*${hex}`, "i");
      expect(tokensCss, `Missing or mismatched ${token}`).toMatch(pattern);
    }
  });

  it("satisfies the Section 3.4 contrast matrix for all 13 surface/foreground pairs", () => {
    const pairs: Array<[string, string, string, number]> = [
      ["Ink on Void", AFTERGLOW_TOKENS["--ink"], AFTERGLOW_TOKENS["--void"], 15],
      ["Ink on Surface", AFTERGLOW_TOKENS["--ink"], AFTERGLOW_TOKENS["--surface"], 13],
      ["Ink on Raised", AFTERGLOW_TOKENS["--ink"], AFTERGLOW_TOKENS["--raised"], 10.5],
      ["Muted on Void", AFTERGLOW_TOKENS["--muted"], AFTERGLOW_TOKENS["--void"], 8],
      ["Muted on Surface", AFTERGLOW_TOKENS["--muted"], AFTERGLOW_TOKENS["--surface"], 7],
      ["Muted on Raised", AFTERGLOW_TOKENS["--muted"], AFTERGLOW_TOKENS["--raised"], 5.5],
      ["Edge on Void", AFTERGLOW_TOKENS["--edge"], AFTERGLOW_TOKENS["--void"], 5],
      ["Edge on Surface", AFTERGLOW_TOKENS["--edge"], AFTERGLOW_TOKENS["--surface"], 4.5],
      ["On-color on Flare", AFTERGLOW_TOKENS["--on-color"], AFTERGLOW_TOKENS["--flare"], 6],
      ["On-color on Wave", AFTERGLOW_TOKENS["--on-color"], AFTERGLOW_TOKENS["--wave"], 10],
      ["On-color on Sun", AFTERGLOW_TOKENS["--on-color"], AFTERGLOW_TOKENS["--sun"], 12],
      ["Flare on Void", AFTERGLOW_TOKENS["--flare"], AFTERGLOW_TOKENS["--void"], 5.8],
      ["Sun on Void", AFTERGLOW_TOKENS["--sun"], AFTERGLOW_TOKENS["--void"], 12],
    ];

    for (const [label, fg, bg, minRatio] of pairs) {
      expect(contrastRatio(fg, bg), `${label} failed min ${minRatio}:1`).toBeGreaterThanOrEqual(
        minRatio,
      );
    }
  });

  it("no raw hex, rgb(), or hsl() colours appear outside src/theme/tokens.css and src/theme/themes.ts", () => {
    for (const [filePath, content] of Object.entries(sourceFiles)) {
      if (
        filePath.endsWith("/theme/tokens.css") ||
        filePath.endsWith("/theme/themes.ts") ||
        filePath.startsWith("./")
      ) {
        continue;
      }
      const hexMatches = content.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
      expect(hexMatches, `Found hex color in ${filePath}`).toEqual([]);
      const fnMatches = content.match(/\b(?:rgb|rgba|hsl|hsla)\s*\(/gi) ?? [];
      expect(fnMatches, `Found rgb()/hsl() color in ${filePath}`).toEqual([]);
    }
  });
});
