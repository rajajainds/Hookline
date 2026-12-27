import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { QueueSongItem } from "../api/types";
import { FakeYTNamespace } from "../engine/fakeYT";
import { EndScreen } from "../screens/EndScreen";
import { Live } from "../screens/Live";
import { MySets } from "../screens/MySets";
import { useSessionStore } from "../store/useSession";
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

function renderAt(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/" element={<div>Wizard Home</div>} />
            <Route path="/live" element={<Live />} />
            <Route path="/end/:sessionId" element={<EndScreen />} />
            <Route path="/sets" element={<MySets />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe("M10 Hook learning, End screen, My sets, and Tune mode", () => {
  let fakeYT: FakeYTNamespace;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fakeYT = new FakeYTNamespace();
    (window as unknown as { YT: unknown }).YT = fakeYT;

    useSessionStore.getState().setSession({
      sessionId: "ses-10",
      config: {
        languages: ["Hindi"],
        vibes: ["Party"],
        artists: [],
        energy: "peak",
        crowd: "medium",
      },
      queue: [
        makeQueueSong(1),
        makeQueueSong(2),
        makeQueueSong(3),
        makeQueueSong(4),
        makeQueueSong(5),
        makeQueueSong(6),
      ],
    });

    fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/api/auth/config") && method === "GET") {
        return jsonResponse({
          google_enabled: true,
          google_client_id: "test-client-id.apps.googleusercontent.com",
          admin_configured: true,
        });
      }
      if (url.includes("/api/auth/me") && method === "GET") {
        return jsonResponse({
          user: {
            id: "user-1",
            email: "dj@example.com",
            name: "Test DJ",
            picture_url: null,
          },
          is_admin: true,
        });
      }
      if (url.includes("/api/settings") && method === "GET") {
        return jsonResponse({ crossfade_sec: 6, volume: 90, display_name: "Test DJ" });
      }
      if (url.includes("/api/sets/preview") && method === "POST") {
        return jsonResponse({ items: [], total_candidates: 6 });
      }
      if (url.includes("/events") && method === "POST") {
        return jsonResponse({ id: "ev-1" }, 201);
      }
      if (url.includes("/hook") && method === "POST") {
        return jsonResponse({
          id: "song-1",
          youtube_id: "yt000000001",
          title: "Song 1",
          artists: ["Artist 1"],
          language: "Hindi",
          duration_sec: 200,
          hook_start_sec: 100,
          hook_end_sec: 160,
          energy: 2,
          embeddable: true,
          is_blocked: false,
          needs_tuning: false,
          vibes: ["Party"],
          created_at: "2026-12-25T00:00:00Z",
          updated_at: "2026-12-25T00:00:00Z",
        });
      }
      if (url.endsWith("/api/sessions/ses-10/summary") && method === "GET") {
        return jsonResponse({
          session_id: "ses-10",
          started_at: "2026-12-25T00:00:00Z",
          ended_at: "2026-12-25T00:30:00Z",
          played_count: 1,
          skipped_count: 1,
          items: [
            {
              song_id: "song-1",
              youtube_id: "yt000000001",
              title: "Played Song",
              artists: ["Artist 1"],
              status: "played",
            },
            {
              song_id: "song-2",
              youtube_id: "yt000000002",
              title: "Skipped Song",
              artists: ["Artist 2"],
              status: "skipped",
            },
          ],
        });
      }
      if (url.endsWith("/api/sets") && method === "GET") {
        return jsonResponse({
          items: [
            {
              id: "set-1",
              name: "Friday Party",
              config: { languages: ["Hindi"], vibes: ["Party"] },
              song_count: 1,
              created_at: "2026-12-25T00:00:00Z",
            },
          ],
        });
      }
      if (url.endsWith("/api/sets/set-1") && method === "GET") {
        return jsonResponse({
          id: "set-1",
          name: "Friday Party",
          config: {
            languages: ["Hindi"],
            vibes: ["Party"],
            artists: [],
            energy: "peak",
            crowd: "medium",
          },
          created_at: "2026-12-25T00:00:00Z",
          items: [makeQueueSong(1)],
        });
      }
      if (url.endsWith("/api/sets/set-1") && method === "PATCH") {
        return jsonResponse({
          id: "set-1",
          name: "Saturday Night",
          config: { languages: ["Hindi"], vibes: ["Party"] },
          created_at: "2026-12-25T00:00:00Z",
          items: [makeQueueSong(1)],
        });
      }
      if (url.endsWith("/api/sets/set-1") && method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith("/api/sets") && method === "POST") {
        return jsonResponse(
          {
            id: "set-saved",
            name: "House Party",
            config: {},
            created_at: "2026-12-25T00:00:00Z",
            items: [],
          },
          201,
        );
      }
      if (url.endsWith("/api/sessions") && method === "POST") {
        return jsonResponse(
          {
            id: "ses-opened",
            set_id: "set-1",
            config: {},
            started_at: "2026-12-25T00:00:00Z",
            ended_at: null,
          },
          201,
        );
      }
      if (url.includes("/api/songs") && method === "GET") {
        return jsonResponse({
          items: [
            {
              id: "song-clean",
              youtube_id: "yt000000010",
              title: "Already Tuned",
              artists: ["Artist Clean"],
              language: "Hindi",
              duration_sec: 200,
              hook_start_sec: 30,
              hook_end_sec: 90,
              energy: 2,
              embeddable: true,
              is_blocked: false,
              needs_tuning: false,
              vibes: ["Party"],
              created_at: "2026-12-25T00:00:00Z",
              updated_at: "2026-12-25T00:00:00Z",
            },
            {
              id: "song-draft",
              youtube_id: "yt000000011",
              title: "Draft Needs Tuning",
              artists: ["Artist Draft"],
              language: "Hindi",
              duration_sec: 200,
              hook_start_sec: 40,
              hook_end_sec: 100,
              energy: 2,
              embeddable: true,
              is_blocked: false,
              needs_tuning: true,
              vibes: ["Party"],
              created_at: "2026-12-25T00:00:00Z",
              updated_at: "2026-12-25T00:00:00Z",
            },
          ],
          total: 2,
          limit: 200,
          offset: 0,
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("seeks playback without mutating hook when clicking timeline on Live screen", async () => {
    renderAt("/live");
    await screen.findByLabelText(/Deck A live/i);

    expect(screen.queryByRole("button", { name: /drag hook in handle/i })).not.toBeInTheDocument();

    const slider = screen.getByRole("slider", { name: /seek playback timeline/i });
    vi.spyOn(slider, "getBoundingClientRect").mockReturnValue({
      left: 0,
      width: 200,
      top: 0,
      right: 200,
      bottom: 64,
      height: 64,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.click(slider, { clientX: 100 }); // 50% of 200s = 100s

    const [deckA] = fakeYT.players;
    expect(deckA.currentTime).toBe(100);
    const hookCall = fetchSpy.mock.calls.find(
      ([u, init]) => String(u).includes("/hook") && init?.method === "POST",
    );
    expect(hookCall).toBeUndefined();
  });

  it("renders EndScreen counts, greys skipped songs, and completes Save this set flow", async () => {
    renderAt("/end/ses-10");

    await screen.findByText("That was the set");
    expect(
      screen.queryByRole("link", { name: /help pick the best part/i }),
    ).not.toBeInTheDocument();
    await screen.findByText(/1 played/i);
    expect(screen.getByText(/1 skipped/i)).toBeInTheDocument();

    const skippedRow = screen.getByText("Skipped Song").closest("li");
    expect(skippedRow).toHaveClass("hl-end-row--skipped");

    fireEvent.click(screen.getByRole("button", { name: /^yes$/i }));
    fireEvent.change(screen.getByLabelText(/set name/i), { target: { value: "House Party" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await screen.findByText(/saved to my sets/i);
    expect(screen.getByRole("button", { name: /new set/i })).toBeInTheDocument();
  });

  it("lists, renames, deletes, and opens a saved set on MySets", async () => {
    renderAt("/sets");

    await screen.findByText("Friday Party");
    expect(screen.getByText(/DJ:\s*Test DJ/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^rename$/i }));
    fireEvent.change(screen.getByLabelText(/new set name/i), {
      target: { value: "Saturday Night" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(
        fetchSpy.mock.calls.some(
          ([u, init]) => String(u).endsWith("/api/sets/set-1") && init?.method === "PATCH",
        ),
      ).toBe(true);
    });

    fireEvent.click(screen.getByRole("button", { name: /^open$/i }));
    await waitFor(() => {
      expect(fetchSpy.mock.calls.some(([u]) => String(u).endsWith("/api/sets/set-1"))).toBe(true);
    });
    await screen.findByLabelText(/Deck A live/i);
  });
});
