import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiFetch, ApiError } from "../api/client";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { FakeYTNamespace } from "../engine/fakeYT";
import { prefetchLeadSec } from "../engine/network";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { Live } from "../screens/Live";
import { useSessionStore } from "../store/useSession";
import { ThemeProvider } from "../theme/ThemeProvider";

function DebounceProbe({ value }: { value: string }) {
  const debounced = useDebouncedValue(value, 250);
  return <span data-testid="debounced">{debounced}</span>;
}

describe("QA Q4/Q5 resilience, error boundary, request id, and low-connectivity", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("OBS-2: ErrorBoundary catches render crashes and keeps Hookline header + Retry usable", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let shouldThrow = true;

    function MaybeBoom() {
      if (shouldThrow) throw new Error("Simulated screen crash");
      return <div>Recovered screen</div>;
    }

    render(
      <ErrorBoundary>
        <MaybeBoom />
      </ErrorBoundary>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/something interrupted this screen/i);
    expect(screen.getByText(/simulated screen crash/i)).toBeInTheDocument();

    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: /^retry$/i }));
    expect(screen.getByText("Recovered screen")).toBeInTheDocument();
    spy.mockRestore();
  });

  it("OBS-1 / A09: apiFetch attaches X-Request-ID onto ApiError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: { code: "bad_host", message: "Unexpected Host header.", fields: {} },
            }),
            {
              status: 400,
              headers: { "Content-Type": "application/json", "X-Request-ID": "abc123def456" },
            },
          ),
      ),
    );

    await expect(apiFetch("/api/health")).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof ApiError &&
        err.requestId === "abc123def456" &&
        err.message.includes("abc123def456")
      );
    });
  });

  it("UI-7: useDebouncedValue coalesces rapid typing into one update after 250ms", () => {
    const { rerender } = render(<DebounceProbe value="" />);
    for (const next of ["a", "ab", "abc", "abcd", "abcde"]) {
      rerender(<DebounceProbe value={next} />);
    }
    expect(screen.getByTestId("debounced")).toHaveTextContent("");
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(screen.getByTestId("debounced")).toHaveTextContent("abcde");
  });

  it("LC-6: prefetchLeadSec adapts across 4g, 3g, 2g, save-data, and holds", () => {
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { effectiveType: "4g", saveData: false },
    });
    expect(prefetchLeadSec(0)).toBe(30);
    expect(prefetchLeadSec(2)).toBe(60);

    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { effectiveType: "3g", saveData: false },
    });
    expect(prefetchLeadSec(0)).toBe(45);

    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { effectiveType: "2g", saveData: true },
    });
    expect(prefetchLeadSec(0)).toBe(75);
    expect(prefetchLeadSec(2)).toBe(90);
  });

  it("LC-1 / LC-3: Live shows offline alert banner and recovers cleanly when online", async () => {
    vi.useRealTimers();
    (window as unknown as { YT: unknown }).YT = new FakeYTNamespace();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })),
    );

    useSessionStore.getState().setSession({
      sessionId: "ses-lc",
      config: {
        languages: ["Hindi"],
        vibes: ["Party"],
        artists: [],
        energy: "peak",
        crowd: "medium",
      },
      queue: [
        {
          id: "lc-1",
          youtube_id: "yt000000001",
          title: "Offline Check Song",
          artists: ["Artist"],
          hook_start_sec: 30,
          hook_end_sec: 90,
          duration_sec: 200,
          energy: 2,
          vibes: ["Party"],
        },
      ],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <MemoryRouter initialEntries={["/live"]}>
            <Routes>
              <Route path="/live" element={<Live />} />
            </Routes>
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>,
    );

    await screen.findByRole("heading", { name: "Offline Check Song" });

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByText(/offline — needs internet to play/i)).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(screen.queryByText(/offline — needs internet to play/i)).not.toBeInTheDocument();
  });
});
