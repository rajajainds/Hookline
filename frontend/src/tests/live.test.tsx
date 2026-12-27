import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QueueSongItem } from "../api/types";
import { FakeYTNamespace } from "../engine/fakeYT";
import { Live } from "../screens/Live";
import { useSessionStore } from "../store/useSession";
import { ThemeProvider } from "../theme/ThemeProvider";

function makeSong(idx: number): QueueSongItem {
  return {
    id: `song-${idx}`,
    youtube_id: `yt00000000${idx}`,
    title: `Live Song ${idx}`,
    artists: [`Artist ${idx}`],
    hook_start_sec: 40,
    hook_end_sec: 100,
    duration_sec: 200,
    energy: ((idx % 3) + 1) as 1 | 2 | 3,
    vibes: ["Party"],
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderLive() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MemoryRouter initialEntries={["/live"]}>
          <Routes>
            <Route path="/live" element={<Live />} />
            <Route path="/end/:sessionId" element={<div>End Screen Mounted</div>} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe("Live screen", () => {
  let fakeYT: FakeYTNamespace;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fakeYT = new FakeYTNamespace();
    (window as unknown as { YT: unknown }).YT = fakeYT;

    useSessionStore.getState().setSession({
      sessionId: "ses-live-1",
      config: {
        languages: ["Hindi"],
        vibes: ["Party"],
        artists: [],
        energy: "peak",
        crowd: "medium",
      },
      queue: [1, 2, 3, 4, 5, 6].map(makeSong),
    });

    fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/api/auth/config") && method === "GET") {
        return jsonResponse({
          google_enabled: false,
          google_client_id: null,
          admin_configured: true,
        });
      }
      if (url.includes("/api/auth/me") && method === "GET") {
        return jsonResponse({ user: null, is_admin: false });
      }
      if (url.includes("/api/settings") && method === "GET") {
        return jsonResponse({ crossfade_sec: 6, volume: 90, display_name: "Raja" });
      }
      if (url.includes("/api/songs") && method === "GET") {
        return jsonResponse({
          items: [
            {
              id: "song-99",
              youtube_id: "yt000000099",
              title: "Requested Hit",
              artists: ["DJ Guest"],
              language: "Hindi",
              duration_sec: 210,
              hook_start_sec: 30,
              hook_end_sec: 90,
              energy: 3,
              embeddable: true,
              is_blocked: false,
              needs_tuning: false,
              vibes: ["Party"],
              created_at: "2026-12-25T00:00:00Z",
              updated_at: "2026-12-25T00:00:00Z",
            },
          ],
          total: 1,
          limit: 50,
          offset: 0,
        });
      }
      if (url.includes("/api/sets/preview") && method === "POST") {
        return jsonResponse({
          items: [makeSong(7), makeSong(8)],
          total_candidates: 12,
        });
      }
      if (url.includes("/events") && method === "POST") {
        return jsonResponse({ id: "ev-1" }, 201);
      }
      if (url.endsWith("/end") && method === "POST") {
        return jsonResponse({ id: "ses-live-1", ended_at: "2026-12-25T01:00:00Z" });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
  });

  it("renders two visible decks, agent line, Play full, rapid consecutive skips, 5-track preload, and top-up", async () => {
    renderLive();

    await screen.findByLabelText(/Deck A live/i);
    expect(screen.getByLabelText(/Deck B cueing Live Song 2/i)).toBeInTheDocument();

    const deckA = screen.getByTestId("deck-a");
    const deckB = screen.getByTestId("deck-b");
    expect(deckA).toBeVisible();
    expect(deckB).toBeVisible();
    expect(deckA).toHaveClass("hl-deck--live");
    expect(deckB).toHaveClass("hl-deck--idle");
    expect(deckA.querySelector(".hl-audio-faceplate")).toHaveTextContent("Live Song 1");
    expect(deckA.querySelector(".hl-audio-faceplate")).toHaveTextContent("Artist 1");
    expect(deckB.querySelector(".hl-audio-faceplate")).toHaveTextContent("Live Song 2");
    expect(deckB.querySelector(".hl-audio-faceplate")).toHaveTextContent("Artist 2");

    const agentRegion = screen.getByRole("status");
    expect(agentRegion).toHaveAttribute("aria-live", "polite");

    // Top-up triggers immediately because remaining after index 0 is 5 songs
    await waitFor(() => {
      const previewCall = fetchSpy.mock.calls.find(
        ([u, init]) => String(u).includes("/api/sets/preview") && init?.method === "POST",
      );
      expect(previewCall).toBeDefined();
      const body = JSON.parse(String(previewCall![1]!.body));
      expect(body.exclude_ids).toContain("song-1");
      expect(body.exclude_ids).toContain("song-6");
    });

    // Play full toggles label to Playing full and lights up outside-hook bars slight whitish, then reverts on toggle off
    expect(document.querySelectorAll(".hl-tbar--full-ink, .hl-tbar--full-past").length).toBe(0);
    const fullBtn = screen.getByRole("button", { name: /play full/i });
    fireEvent.click(fullBtn);
    expect(screen.getByRole("button", { name: /playing full/i })).toBeInTheDocument();
    expect(document.querySelectorAll(".hl-tbar--full-ink, .hl-tbar--full-past").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /playing full/i }));
    expect(screen.getByRole("button", { name: /play full/i })).toBeInTheDocument();
    expect(document.querySelectorAll(".hl-tbar--full-ink, .hl-tbar--full-past").length).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: /play full/i }));
    expect(screen.getByRole("button", { name: /playing full/i })).toBeInTheDocument();

    // Decks render audio-only faceplates and lock hook dragging & volume/crossfade sliders
    expect(screen.queryByRole("button", { name: /drag hook in handle/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/crossfade/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/master volume/i)).not.toBeInTheDocument();
    const [deckAPlayer] = fakeYT.players;
    expect(deckAPlayer.options.playerVars?.controls).toBe(1);
    expect(deckAPlayer.volume).toBe(80);

    // Open Queue drawer to use Timestamp jump
    fireEvent.click(screen.getByRole("button", { name: /\+ play next/i }));
    fireEvent.change(screen.getByLabelText(/jump to timestamp/i), { target: { value: "2:15" } });
    fireEvent.click(screen.getByRole("button", { name: /^go$/i }));
    expect(deckAPlayer.currentTime).toBe(135);
    fireEvent.click(screen.getByRole("button", { name: /close dialog/i }));

    // Preloads active + next + 3 standby tracks (5 songs warm in browser)
    expect(fakeYT.players.length).toBeGreaterThanOrEqual(5);

    // Rapid consecutive skips work immediately while mixing (skip song 1 -> 2 -> 3)
    const skipBtn = screen.getByRole("button", { name: /^skip$/i });
    fireEvent.click(skipBtn);
    expect(skipBtn).not.toBeDisabled();
    fireEvent.click(skipBtn);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Live Song 3" })).toBeInTheDocument();
    });
  });

  it("shows dimmed Paused overlay and Resume CTA when paused, supports Play next drawer, Remove next, and End set", async () => {
    renderLive();
    await screen.findByLabelText(/Deck A live/i);

    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(
      screen.queryByText(/keep this tab visible so mixes stay on time/i),
    ).not.toBeInTheDocument();

    // Clicking Pause timer pill dims stage and renders PAUSED overlay + Resume CTA
    fireEvent.click(screen.getByRole("button", { name: /pause playback/i }));
    expect(screen.getByText("PAUSED")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^resume$/i }));
    expect(screen.queryByText("PAUSED")).not.toBeInTheDocument();

    // Spacebar pauses on single press down, ignores held repeat events, and resumes on second press
    fireEvent.keyDown(window, { code: "Space", repeat: false });
    expect(screen.getByText("PAUSED")).toBeInTheDocument();
    fireEvent.keyDown(window, { code: "Space", repeat: true });
    fireEvent.keyDown(window, { code: "Space", repeat: true });
    expect(screen.getByText("PAUSED")).toBeInTheDocument();
    fireEvent.keyUp(window, { code: "Space" });
    expect(screen.getByText("PAUSED")).toBeInTheDocument();
    fireEvent.keyDown(window, { code: "Space", repeat: false });
    expect(screen.queryByText("PAUSED")).not.toBeInTheDocument();

    // Play next drawer search -> insertNext -> Remove next
    fireEvent.click(screen.getByRole("button", { name: /\+ play next/i }));
    fireEvent.change(screen.getByLabelText(/search library to play next/i), {
      target: { value: "Requested" },
    });
    const playNextBtn = await screen.findByRole("button", { name: /^play next$/i });
    fireEvent.click(playNextBtn);
    expect(screen.getByLabelText(/Deck B cueing Requested Hit/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /remove next/i }));
    expect(screen.getByLabelText(/Deck B cueing Live Song 2/i)).toBeInTheDocument();

    // End set asks confirmation before navigating
    fireEvent.click(screen.getByRole("button", { name: /end set/i }));
    const confirmBtn = await screen.findByRole("button", { name: /confirm end set/i });
    fireEvent.click(confirmBtn);
    await screen.findByText("End Screen Mounted");
  });

  it("shifts timeline playhead cursor in sync as playback timer advances on Live screen", async () => {
    renderLive();
    await screen.findByLabelText(/Deck A live/i);

    const clockEl = screen.getByTestId("timeline-clock");
    const slider = screen.getByRole("slider", { name: /seek playback timeline/i });
    const playhead = document.querySelector(".hl-timeline-playhead") as HTMLElement | null;
    expect(playhead).not.toBeNull();
    expect(clockEl).toHaveTextContent("0:40 / 3:20");
    expect(slider).toHaveAttribute("aria-valuenow", "40");
    expect(parseFloat(playhead!.style.left)).toBeCloseTo(20, 0);

    // Advance active Deck A time to 70s (35% of 200s) and let tick update the UI
    const [deckA] = fakeYT.players;
    await act(async () => {
      deckA.setCurrentTime(70);
      await new Promise((r) => setTimeout(r, 320));
    });

    expect(clockEl).toHaveTextContent("1:10 / 3:20");
    expect(Number(slider.getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(70);
    expect(parseFloat(playhead!.style.left)).toBeGreaterThanOrEqual(35);

    // Advance to 90s (45% of 200s)
    await act(async () => {
      deckA.setCurrentTime(90);
      await new Promise((r) => setTimeout(r, 320));
    });

    expect(clockEl).toHaveTextContent("1:30 / 3:20");
    expect(Number(slider.getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(90);
    expect(parseFloat(playhead!.style.left)).toBeGreaterThanOrEqual(45);
  });

  it("fetches next songs via queue top-up and advances into the newly fetched track", async () => {
    useSessionStore.getState().setSession({
      sessionId: "ses-topup",
      config: {
        languages: ["Hindi"],
        vibes: ["Party"],
        artists: [],
        energy: "peak",
        crowd: "medium",
      },
      queue: [1, 2, 3].map(makeSong),
    });

    renderLive();
    await screen.findByRole("heading", { name: "Live Song 1" });

    // Wait for /api/sets/preview to fetch next songs [Live Song 7, Live Song 8]
    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(
          ([u, init]) => String(u).includes("/api/sets/preview") && init?.method === "POST",
        ),
      ).toBe(true);
    });

    // Advance through Song 1 -> Song 2 -> Song 3 -> topped-up Live Song 7
    for (const expectedTitle of ["Live Song 2", "Live Song 3", "Live Song 7"]) {
      fireEvent.click(screen.getByRole("button", { name: /^skip$/i }));
      await waitFor(
        () => {
          expect(screen.getByRole("heading", { name: expectedTitle })).toBeInTheDocument();
        },
        { timeout: 3500 },
      );
    }
  });

  it("shows live playhead timestamp tick and hook hover timestamp preview on Timeline", async () => {
    useSessionStore.getState().setSession({
      sessionId: "ses-hover",
      config: {
        languages: ["Hindi"],
        vibes: ["Party"],
        artists: [],
        energy: "peak",
        crowd: "medium",
      },
      queue: [makeSong(1)],
    });

    const { container } = renderLive();
    await screen.findByRole("heading", { name: "Live Song 1" });

    const slider = screen.getByRole("slider", { name: /seek playback timeline/i });
    expect(screen.getByTestId("timeline-clock")).toHaveTextContent("0:40 / 3:20");
    expect(container.querySelector(".hl-hb-label--in")).toHaveTextContent("IN 0:40");
    expect(container.querySelector(".hl-hb-label--out")).toHaveTextContent("OUT 1:40");

    vi.spyOn(slider, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 200,
      bottom: 64,
      width: 200,
      height: 64,
      toJSON: () => ({}),
    });

    // Hover inside the hook window (40s..100s on 200s track => 35% => clientX 70 => 70s = 1:10)
    fireEvent.mouseMove(slider, { clientX: 70 });
    const tip = container.querySelector(".hl-timeline-hover-tip");
    expect(tip).toHaveTextContent("Hook 0:40–1:40 · 1:10");

    fireEvent.mouseLeave(slider);
    expect(container.querySelector(".hl-timeline-hover-tip")).toBeNull();
  });
});
