import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeYTNamespace } from "../engine/fakeYT";
import { Admin } from "../screens/Admin";
import { Library } from "../screens/Library";
import { ThemeProvider } from "../theme/ThemeProvider";

function createTestWrapper(initialPath = "/library") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <MemoryRouter initialEntries={[initialPath]}>{children}</MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>
    );
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Library & AddSongDialog", () => {
  let fakeYT: FakeYTNamespace;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fakeYT = new FakeYTNamespace();
    (window as unknown as { YT: unknown }).YT = fakeYT;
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
        return jsonResponse({ user: null, is_admin: true });
      }
      if (url.includes("/api/vibes") && method === "GET") {
        return jsonResponse({
          items: [
            {
              id: "v1",
              name: "Party",
              slug: "party",
              is_builtin: true,
              theme: null,
              song_count: 1,
            },
            { id: "v2", name: "Sad", slug: "sad", is_builtin: true, theme: null, song_count: 0 },
          ],
        });
      }
      if (url.includes("/api/languages") && method === "GET") {
        return jsonResponse({ items: [{ language: "Hindi", song_count: 1 }] });
      }
      if (url.includes("/api/artists") && method === "GET") {
        return jsonResponse({ items: [{ id: "a1", name: "Artist One", song_count: 1 }] });
      }
      if (url.includes("/api/requests") && method === "GET") {
        return jsonResponse({ items: [] });
      }
      if (url.includes("/api/songs") && method === "GET") {
        return jsonResponse({
          items: [
            {
              id: "s1",
              youtube_id: "dQw4w9WgXcQ",
              title: "Existing Track",
              artists: ["Artist One"],
              language: "Hindi",
              duration_sec: 200,
              hook_start_sec: 40,
              hook_end_sec: 100,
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
      if (url.includes("/api/youtube/resolve") && method === "POST") {
        return jsonResponse({
          kind: "video",
          youtube_id: "newvid00001",
          playlist_id: null,
          title: "Resolved Party Song",
          channel: "DJ Channel - Topic",
          duration_sec: 250,
          embeddable: true,
          provider: "data_api",
        });
      }
      if (url.endsWith("/api/songs") && method === "POST") {
        return jsonResponse(
          {
            id: "s2",
            youtube_id: "newvid00001",
            title: "Resolved Party Song",
            artists: ["DJ Channel"],
            language: "Hindi",
            duration_sec: 250,
            hook_start_sec: 55,
            hook_end_sec: 115,
            energy: 2,
            embeddable: true,
            is_blocked: false,
            needs_tuning: false,
            vibes: ["Party"],
            created_at: "2026-12-25T00:00:00Z",
            updated_at: "2026-12-25T00:00:00Z",
          },
          201,
        );
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("filters songs via API query params when search and filters change", async () => {
    const Wrapper = createTestWrapper();
    render(<Library />, { wrapper: Wrapper });

    await screen.findByText("Existing Track");

    fireEvent.change(screen.getByLabelText(/search songs/i), {
      target: { value: "Midnight" },
    });
    fireEvent.change(screen.getByLabelText(/filter by language/i), {
      target: { value: "Hindi" },
    });
    fireEvent.change(screen.getByLabelText(/filter by vibe/i), {
      target: { value: "Party" },
    });

    await waitFor(() => {
      const songCalls = fetchSpy.mock.calls
        .map(([u]) => String(u))
        .filter((u) => u.includes("/api/songs?"));
      expect(
        songCalls.some(
          (u) =>
            u.includes("q=Midnight") && u.includes("language=Hindi") && u.includes("vibe=Party"),
        ),
      ).toBe(true);
    });
  });

  it("resolves link, uses FakeYT preview time buttons, and saves new song in Admin", async () => {
    const Wrapper = createTestWrapper("/jainraja");
    render(<Admin />, { wrapper: Wrapper });

    await screen.findByText("Existing Track");
    fireEvent.click(screen.getByRole("button", { name: /^add song$/i }));

    const urlInput = screen.getByLabelText(/youtube link/i);
    fireEvent.change(urlInput, {
      target: { value: "https://music.youtube.com/watch?v=newvid00001" },
    });
    fireEvent.click(screen.getByRole("button", { name: /resolve/i }));

    await screen.findByDisplayValue("Resolved Party Song");

    const previewPlayer = fakeYT.players[fakeYT.players.length - 1];
    expect(previewPlayer).toBeDefined();
    previewPlayer.setDuration(250);
    previewPlayer.setCurrentTime(55);
    fireEvent.click(screen.getByRole("button", { name: /use preview time for in/i }));

    previewPlayer.setCurrentTime(115);
    fireEvent.click(screen.getByRole("button", { name: /use preview time for out/i }));

    expect(screen.getByLabelText(/hook start/i)).toHaveValue("0:55");
    expect(screen.getByLabelText(/hook end/i)).toHaveValue("1:55");

    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/^language$/i), { target: { value: "Hindi" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Party" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /save song/i }));

    await waitFor(() => {
      const postCall = fetchSpy.mock.calls.find(
        ([u, init]) => String(u).endsWith("/api/songs") && init?.method === "POST",
      );
      expect(postCall).toBeDefined();
      const body = JSON.parse(String(postCall![1]!.body));
      expect(body.youtube_id).toBe("newvid00001");
      expect(body.hook_start_sec).toBe(55);
      expect(body.hook_end_sec).toBe(115);
      expect(body.vibes).toContain("Party");
    });
  });

  it("offers to update the existing song when POST /api/songs returns 409 song_exists", async () => {
    const baseFetch = fetchSpy;
    fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url.endsWith("/api/songs") && method === "POST") {
        return jsonResponse(
          {
            error: {
              code: "song_exists",
              message: "Song already exists.",
              fields: { youtube_id: "Already exists", existing_id: "s1" },
            },
          },
          409,
        );
      }
      if (url.endsWith("/api/songs/s1") && method === "PATCH") {
        return jsonResponse({
          id: "s1",
          youtube_id: "dQw4w9WgXcQ",
          title: "Updated Track",
          artists: ["Artist One"],
          language: "Hindi",
          duration_sec: 200,
          hook_start_sec: 40,
          hook_end_sec: 100,
          energy: 2,
          embeddable: true,
          is_blocked: false,
          needs_tuning: false,
          vibes: ["Party"],
          created_at: "2026-12-25T00:00:00Z",
          updated_at: "2026-12-25T00:00:00Z",
        });
      }
      return baseFetch(input, init);
    });
    vi.stubGlobal("fetch", fetchSpy);

    const Wrapper = createTestWrapper("/jainraja");
    render(<Admin />, { wrapper: Wrapper });

    await screen.findByText("Existing Track");
    fireEvent.click(screen.getByRole("button", { name: /^add song$/i }));

    fireEvent.change(screen.getByLabelText(/youtube link/i), {
      target: { value: "https://youtu.be/dQw4w9WgXcQ" },
    });
    fireEvent.click(screen.getByRole("button", { name: /resolve/i }));
    await screen.findByDisplayValue("Resolved Party Song");

    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/^language$/i), { target: { value: "Hindi" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Party" }));
    fireEvent.click(within(dialog).getByRole("button", { name: /save song/i }));

    const updateBtn = await screen.findByRole("button", { name: /update existing song/i });
    fireEvent.click(updateBtn);

    await waitFor(() => {
      const patchCall = fetchSpy.mock.calls.find(
        ([u, init]) => String(u).endsWith("/api/songs/s1") && init?.method === "PATCH",
      );
      expect(patchCall).toBeDefined();
    });
  });
});
