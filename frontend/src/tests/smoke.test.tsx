import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import App from "../App";
import { useWizardStore } from "../store/useWizard";
import { DEFAULT_THEME } from "../theme/themes";

describe("Home smoke test", () => {
  beforeEach(() => {
    useWizardStore.getState().reset();
  });

  it("renders the Hookline Intro Hero with Afterglow tokens and enters Step 1", () => {
    render(<App />);

    expect(screen.getByRole("heading", { name: /^hookline$/i })).toBeInTheDocument();
    const startBtn = screen.getByRole("button", { name: /start a set/i });
    expect(document.documentElement.style.getPropertyValue("--void")).toBe(DEFAULT_THEME.void);
    expect(DEFAULT_THEME.void).toBe("#0E0A1F");

    fireEvent.click(startBtn);
    expect(screen.getByRole("heading", { name: /what are we playing\?/i })).toBeInTheDocument();
  });

  it("blocks contextmenu inspection, non-input selection, and DevTools hotkeys", () => {
    render(<App />);

    const ctxEv = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    window.dispatchEvent(ctxEv);
    expect(ctxEv.defaultPrevented).toBe(true);

    const f12Ev = new KeyboardEvent("keydown", { key: "F12", code: "F12", cancelable: true });
    window.dispatchEvent(f12Ev);
    expect(f12Ev.defaultPrevented).toBe(true);

    const inspectEv = new KeyboardEvent("keydown", {
      key: "I",
      ctrlKey: true,
      shiftKey: true,
      cancelable: true,
    });
    window.dispatchEvent(inspectEv);
    expect(inspectEv.defaultPrevented).toBe(true);

    const selectEv = new Event("selectstart", { bubbles: true, cancelable: true });
    document.body.dispatchEvent(selectEv);
    expect(selectEv.defaultPrevented).toBe(true);
  });
});
