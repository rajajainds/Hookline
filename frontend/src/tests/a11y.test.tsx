import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QueueSongItem } from "../api/types";
import { FakeYTNamespace } from "../engine/fakeYT";
import { Admin } from "../screens/Admin";
import { EndScreen } from "../screens/EndScreen";
import { Library } from "../screens/Library";
import { Live } from "../screens/Live";
import { MySets } from "../screens/MySets";
import { NotFound } from "../screens/NotFound";
import { Wizard } from "../screens/Wizard";
import { useSessionStore } from "../store/useSession";
import { useWizardStore } from "../store/useWizard";
import { ThemeProvider } from "../theme/ThemeProvider";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function makeQueueSong(idx: number): QueueSongItem {
  return {
    id: `song-${idx}`,
    youtube_id: `yt00000000${idx}`,
    title: `Song ${idx}`,
    artists: [`Artist ${idx}`],
    hook_start_sec: 40,
    hook_end_sec: 100,
    duration_sec: 200,
    energy: 2,
    vibes: ["Party"],
  };
}

function renderScreen(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/" element={<Wizard />} />
            <Route path="/library" element={<Library />} />
            <Route path="/jainraja" element={<Admin />} />
            <Route path="/live" element={<Live />} />
            <Route path="/end/:sessionId" element={<EndScreen />} />
            <Route path="/sets" element={<MySets />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe("M11 Accessibility, keyboard shortcuts, and error states", () => {
  let fakeYT: FakeYTNamespace;

  beforeEach(() => {
    fakeYT = new FakeYTNamespace();
    (window as unknown as { YT: unknown }).YT = fakeYT;
    useWizardStore.getState().reset();
    useSessionStore.getState().setSession({
      sessionId: "ses-a11y",
      config: {
        languages: ["Hindi"],
        vibes: ["Party"],
        artists: [],
        energy: "peak",
        crowd: "medium",
      },
      queue: [1, 2, 3, 4, 5, 6].map(makeQueueSong),
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/auth/config")) {
          return jsonResponse({
            google_enabled: false,
            google_client_id: null,
            admin_configured: true,
          });
        }
        if (url.includes("/api/auth/me")) {
          return jsonResponse({
            user: { id: "u1", email: "dj@gmail.com", name: "DJ", picture_url: null },
            is_admin: true,
          });
        }
        if (url.includes("/api/languages")) {
          return jsonResponse({ items: [{ language: "Hindi", song_count: 3 }] });
        }
        if (url.includes("/api/vibes")) {
          return jsonResponse({
            items: [
              {
                id: "v1",
                name: "Party",
                slug: "party",
                is_builtin: true,
                theme: null,
                song_count: 3,
              },
            ],
          });
        }
        if (url.includes("/api/artists")) {
          return jsonResponse({ items: [{ id: "a1", name: "Artist 1", song_count: 3 }] });
        }
        if (url.includes("/api/songs")) {
          return jsonResponse({
            items: [
              {
                ...makeQueueSong(1),
                language: "Hindi",
                embeddable: true,
                is_blocked: false,
                needs_tuning: false,
                created_at: "2026-12-25T00:00:00Z",
                updated_at: "2026-12-25T00:00:00Z",
              },
            ],
            total: 1,
            limit: 50,
            offset: 0,
          });
        }
        if (url.includes("/api/requests")) return jsonResponse({ items: [] });
        if (url.includes("/api/settings")) {
          return jsonResponse({ crossfade_sec: 6, volume: 90, display_name: "Raja" });
        }
        if (url.includes("/api/sets/preview")) {
          return jsonResponse({ items: [], total_candidates: 6 });
        }
        if (url.includes("/api/sets")) {
          return jsonResponse({
            items: [
              {
                id: "set-1",
                name: "Saved Set",
                config: { languages: ["Hindi"], vibes: ["Party"] },
                song_count: 1,
                created_at: "2026-12-25T00:00:00Z",
              },
            ],
          });
        }
        if (url.includes("/summary")) {
          return jsonResponse({
            session_id: "ses-a11y",
            started_at: "2026-12-25T00:00:00Z",
            ended_at: "2026-12-25T00:10:00Z",
            played_count: 1,
            skipped_count: 0,
            items: [
              {
                song_id: "song-1",
                youtube_id: "yt000000001",
                title: "Song 1",
                artists: ["Artist 1"],
                status: "played",
              },
            ],
          });
        }
        return jsonResponse({}, 200);
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ["/", /start a set/i],
    ["/library", /no songs found|songs matching/i],
    ["/jainraja", /add song directly to a category/i],
    ["/live", /deck a · live/i],
    ["/end/ses-a11y", /that was the set/i],
    ["/sets", /saved set/i],
    ["/unknown-route", /you seem to be lost/i],
  ])("has zero axe-core violations on %s", async (route, readyMatcher) => {
    const { container } = renderScreen(route);
    await screen.findByText(readyMatcher);

    const results = await axe.run(container, {
      rules: {
        // jsdom does not render full visual stylesheets for color-contrast calculation
        "color-contrast": { enabled: false },
      },
    });
    expect(results.violations).toEqual([]);
  });

  it("handles keyboard shortcuts (Space, F, S) on Live screen", async () => {
    renderScreen("/live");
    await screen.findByText(/deck a · live/i);

    fireEvent.keyDown(window, { code: "Space" });
    expect(screen.getByRole("button", { name: /^resume$/i })).toBeInTheDocument();

    fireEvent.keyDown(window, { code: "Space" });
    expect(screen.getByRole("button", { name: /pause playback/i })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "f" });
    expect(screen.getByRole("button", { name: /playing full/i })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "s" });
    expect(screen.getByRole("status")).toHaveTextContent(/skipped/i);
  });

  it("shows a retry state when an API call fails instead of a blank screen", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("Server Error", { status: 500 })),
    );
    renderScreen("/library");

    const retryBtn = await screen.findByRole("button", { name: /retry/i });
    expect(retryBtn).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/could not load songs/i)).toBeInTheDocument();
    });
  });
});
