import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeYTNamespace } from "../engine/fakeYT";
import { Admin } from "../screens/Admin";
import { EndScreen } from "../screens/EndScreen";
import { MySets } from "../screens/MySets";
import { useSessionStore } from "../store/useSession";
import { ThemeProvider } from "../theme/ThemeProvider";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderWithRouter(initialPath: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/jainraja" element={<Admin />} />
            <Route path="/end/:sessionId" element={<EndScreen />} />
            <Route path="/sets" element={<MySets />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe("Google Login gating and Admin password panel", () => {
  beforeEach(() => {
    (window as unknown as { YT: unknown }).YT = new FakeYTNamespace();
    useSessionStore.getState().setSession({
      sessionId: "ses-auth",
      config: {
        languages: ["Hindi"],
        vibes: ["Party"],
        artists: [],
        energy: "peak",
        crowd: "medium",
      },
      queue: [
        {
          id: "song-1",
          youtube_id: "yt000000001",
          title: "Track One",
          artists: ["DJ"],
          hook_start_sec: 30,
          hook_end_sec: 90,
          duration_sec: 200,
          energy: 2,
          vibes: ["Party"],
        },
      ],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.google;
  });

  it("requires Google Sign-In when saving a set on EndScreen and viewing MySets", async () => {
    let signedInUser: { id: string; email: string; name: string; picture_url: null } | null = null;
    let capturedCallback: ((res: { credential?: string }) => void) | null = null;

    window.google = {
      accounts: {
        id: {
          initialize: ({ callback }) => {
            capturedCallback = callback;
          },
          renderButton: (el) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = "Sign in with Google";
            btn.onclick = () => capturedCallback?.({ credential: "fake-gis-jwt" });
            el.appendChild(btn);
          },
        },
      },
    };

    const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/api/auth/config")) {
        return jsonResponse({
          google_enabled: true,
          google_client_id: "test-client.apps.googleusercontent.com",
          admin_configured: true,
        });
      }
      if (url.includes("/api/auth/me")) {
        return jsonResponse({ user: signedInUser, is_admin: false });
      }
      if (url.endsWith("/api/auth/google") && method === "POST") {
        signedInUser = {
          id: "user-alice",
          email: "alice@gmail.com",
          name: "Alice",
          picture_url: null,
        };
        return jsonResponse({ user: signedInUser });
      }
      if (url.includes("/summary")) {
        return jsonResponse({
          session_id: "ses-auth",
          started_at: "2026-12-25T00:00:00Z",
          ended_at: "2026-12-25T00:10:00Z",
          played_count: 1,
          skipped_count: 0,
          items: [
            {
              song_id: "song-1",
              youtube_id: "yt000000001",
              title: "Track One",
              artists: ["DJ"],
              status: "played",
            },
          ],
        });
      }
      if (url.endsWith("/api/sets") && method === "POST") {
        return jsonResponse(
          {
            id: "set-new",
            name: "Alice Friday",
            config: {},
            created_at: "2026-12-25T00:00:00Z",
            items: [],
          },
          201,
        );
      }
      return jsonResponse({ items: [] });
    });
    vi.stubGlobal("fetch", fetchSpy);

    renderWithRouter("/end/ses-auth");
    await screen.findByText(/save this set\?/i);
    fireEvent.click(screen.getByRole("button", { name: /^yes$/i }));

    // Must prompt for Google Sign-In instead of set-name input
    await screen.findByText(/sign in with google to save this set/i);
    const gisBtn = await screen.findByRole("button", { name: /sign in with google/i });
    fireEvent.click(gisBtn);

    // Once signed in with Google, set-name form opens and saves
    await screen.findByText(/saving as alice \(alice@gmail\.com\)/i);
    fireEvent.change(screen.getByLabelText(/set name/i), { target: { value: "Alice Friday" } });
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await screen.findByText(/saved to my sets/i);
  });

  it("requires Google Sign-In on MySets when signed out", async () => {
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
          return jsonResponse({ user: null, is_admin: false });
        }
        if (url.includes("/api/settings")) {
          return jsonResponse({ crossfade_sec: 6, volume: 90, display_name: "Local DJ" });
        }
        return jsonResponse({}, 401);
      }),
    );

    renderWithRouter("/sets");
    await screen.findByText(/sign in with google to view your saved sets/i);
  });

  it("protects Admin Panel behind secret password and preselects target category when adding a song", async () => {
    let unlocked = false;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";

        if (url.includes("/api/auth/config")) {
          return jsonResponse({
            google_enabled: false,
            google_client_id: null,
            admin_configured: true,
          });
        }
        if (url.includes("/api/auth/me")) {
          return jsonResponse({ user: null, is_admin: unlocked });
        }
        if (url.endsWith("/api/admin/login") && method === "POST") {
          const body = JSON.parse(String(init?.body ?? "{}"));
          if (body.password !== "my-secret") {
            return jsonResponse(
              {
                error: {
                  code: "invalid_admin_password",
                  message: "Incorrect admin password.",
                  fields: {},
                },
              },
              401,
            );
          }
          unlocked = true;
          return jsonResponse({ is_admin: true });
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
                song_count: 1,
              },
              {
                id: "v2",
                name: "Chill",
                slug: "chill",
                is_builtin: true,
                theme: null,
                song_count: 0,
              },
            ],
          });
        }
        if (url.includes("/api/languages")) return jsonResponse({ items: [] });
        if (url.includes("/api/artists")) return jsonResponse({ items: [] });
        if (url.includes("/api/requests")) {
          return jsonResponse({
            items: [
              {
                id: "req-1",
                title_text: "Kala Chashma",
                artist_text: "Badshah",
                song_url: "https://www.youtube.com/watch?v=k4yXQkG2s1E",
                status: "open",
                created_at: "2026-12-26T00:00:00Z",
              },
            ],
          });
        }
        if (url.includes("/api/songs"))
          return jsonResponse({ items: [], total: 0, limit: 50, offset: 0 });
        return jsonResponse({});
      }),
    );

    renderWithRouter("/jainraja");

    await screen.findByLabelText(/secret password/i);
    fireEvent.change(screen.getByLabelText(/secret password/i), { target: { value: "wrong" } });
    fireEvent.click(screen.getByRole("button", { name: /unlock admin panel/i }));
    await screen.findByText(/incorrect admin password/i);

    fireEvent.change(screen.getByLabelText(/secret password/i), { target: { value: "my-secret" } });
    fireEvent.click(screen.getByRole("button", { name: /unlock admin panel/i }));

    await screen.findByText(/add song directly to a category/i);
    fireEvent.click(screen.getByRole("button", { name: /chill \(0\)/i }));
    fireEvent.click(screen.getByRole("button", { name: /add song to chill/i }));

    const dialog = await screen.findByRole("dialog");
    await waitFor(() => {
      expect(within(dialog).getByRole("button", { name: "Chill" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /close dialog/i }));

    // Requests tab displays song name, artist, clickable song link, and prefills AddSongDialog
    fireEvent.click(screen.getByRole("tab", { name: /requests \(1\)/i }));
    await screen.findByText("Kala Chashma");
    const linkEl = screen.getByRole("link", {
      name: "https://www.youtube.com/watch?v=k4yXQkG2s1E",
    });
    expect(linkEl).toHaveAttribute("href", "https://www.youtube.com/watch?v=k4yXQkG2s1E");
    const reqRow = screen.getByText("Kala Chashma").closest("article")!;
    fireEvent.click(within(reqRow).getByRole("button", { name: /^add song$/i }));
    const reqDialog = await screen.findByRole("dialog");
    expect(
      within(reqDialog).getByDisplayValue("https://www.youtube.com/watch?v=k4yXQkG2s1E"),
    ).toBeInTheDocument();
    expect(within(reqDialog).getByDisplayValue("Kala Chashma")).toBeInTheDocument();
  });
});
