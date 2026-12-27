import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

function renderWizard() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route path="/" element={<Wizard />} />
            <Route path="/live" element={<div>Live Screen Mounted</div>} />
            <Route path="/sets" element={<div>My Sets Screen</div>} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe("Set Wizard and Tonight's set", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    useWizardStore.getState().reset();
    useSessionStore.getState().clearSession();

    fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url.includes("/api/languages") && method === "GET") {
        return jsonResponse({
          items: [
            { language: "Hindi", song_count: 12 },
            { language: "Punjabi", song_count: 5 },
          ],
        });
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
              song_count: 10,
            },
            { id: "v2", name: "Sad", slug: "sad", is_builtin: true, theme: null, song_count: 2 },
          ],
        });
      }
      if (url.includes("/api/artists") && method === "GET") {
        const hasSearch = url.includes("q=Arijit");
        const bulkArtists = Array.from({ length: 28 }, (_, idx) => ({
          id: `a-extra-${idx}`,
          name: `Extra Artist ${idx + 1}`,
          song_count: 1,
        }));
        return jsonResponse({
          items: hasSearch
            ? [{ id: "a1", name: "Arijit Singh", song_count: 4 }]
            : [
                { id: "a1", name: "Arijit Singh", song_count: 4 },
                { id: "a2", name: "Diljit Dosanjh", song_count: 6 },
                ...bulkArtists,
              ],
        });
      }
      if (url.includes("/api/sets/preview") && method === "POST") {
        return jsonResponse({
          items: [
            {
              id: "song-1",
              youtube_id: "yt000000001",
              title: "First Banger",
              artists: ["Diljit Dosanjh"],
              hook_start_sec: 40,
              hook_end_sec: 100,
              duration_sec: 210,
              energy: 3,
              vibes: ["Party"],
            },
            {
              id: "song-2",
              youtube_id: "yt000000002",
              title: "Second Track",
              artists: ["Arijit Singh"],
              hook_start_sec: 55,
              hook_end_sec: 115,
              duration_sec: 240,
              energy: 2,
              vibes: ["Party"],
            },
            {
              id: "song-3",
              youtube_id: "yt000000003",
              title: "Third Track",
              artists: ["Badshah"],
              hook_start_sec: 20,
              hook_end_sec: 80,
              duration_sec: 195,
              energy: 3,
              vibes: ["Party"],
            },
          ],
          total_candidates: 42,
        });
      }
      if (url.endsWith("/api/requests") && method === "POST") {
        return jsonResponse(
          {
            id: "req-1",
            title_text: "Kala Chashma",
            artist_text: "Badshah",
            status: "open",
            created_at: "2026-12-25T00:00:00Z",
          },
          201,
        );
      }
      if (url.endsWith("/api/sessions") && method === "POST") {
        return jsonResponse(
          {
            id: "ses-1",
            set_id: null,
            config: {},
            started_at: "2026-12-25T00:00:00Z",
            ended_at: null,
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

  it("walks Intro Hero -> steps 1 to 5 and back keeping answers, enforces vibe selection, caps artists with Show all toggle", async () => {
    renderWizard();

    // Intro Hero -> Step 1
    fireEvent.click(screen.getByRole("button", { name: /start a set/i }));

    expect(screen.getByText("1 / 5")).toBeInTheDocument();
    const nextBtn = screen.getByRole("button", { name: /next/i });
    expect(nextBtn).toBeDisabled();

    // Step 1: select Hindi
    const hindiTile = await screen.findByRole("button", { name: /hindi/i });
    expect(hindiTile).toHaveTextContent("12 songs ready");
    fireEvent.click(hindiTile);
    expect(nextBtn).toBeEnabled();
    fireEvent.click(nextBtn);

    // Step 2: Vibe required
    expect(screen.getByText("2 / 5")).toBeInTheDocument();
    const step2Next = screen.getByRole("button", { name: /next/i });
    expect(step2Next).toBeDisabled();

    const partyTile = await screen.findByRole("button", { name: /party/i });
    fireEvent.click(partyTile);
    expect(step2Next).toBeEnabled();
    fireEvent.click(step2Next);

    // Step 3: Guest list shows top 24 + Show all toggle + live search
    expect(screen.getByText("3 / 5")).toBeInTheDocument();
    await screen.findByText("Diljit Dosanjh");
    expect(screen.queryByText("Extra Artist 28")).not.toBeInTheDocument();
    const showAllBtn = screen.getByRole("button", { name: /show all 30 artists/i });
    fireEvent.click(showAllBtn);
    expect(screen.getByText("Extra Artist 28")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/search artists/i), {
      target: { value: "Arijit" },
    });
    await waitFor(() => {
      expect(fetchSpy.mock.calls.some(([u]) => String(u).includes("q=Arijit"))).toBe(true);
    });
    fireEvent.click(screen.getByRole("button", { name: /skip, surprise me/i }));

    // Step 4: Energy & crowd + Back preserves Step 2 vibe
    expect(screen.getByText("4 / 5")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /only bangers/i }));
    fireEvent.click(screen.getByRole("button", { name: /20\+/i }));
    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(screen.getByText("3 / 5")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /next/i }));

    // Step 4 -> Step 5
    fireEvent.click(screen.getByRole("button", { name: /build set/i }));
    expect(screen.getByText("5 / 5")).toBeInTheDocument();
    await screen.findByText("First Banger");
    expect(screen.getByText("0:40 to 1:40")).toBeInTheDocument();
    expect(screen.getByText(/more keep coming all night/i)).toBeInTheDocument();

    // Change returns to Step 1 keeping selections
    fireEvent.click(screen.getByRole("button", { name: /change/i }));
    expect(screen.getByText("1 / 5")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /hindi/i })).toHaveAttribute("aria-pressed", "true");
  });

  it("removes and reorders songs before Approve and play, shows 1s floor loader, and submits requests", async () => {
    renderWizard();

    fireEvent.click(screen.getByRole("button", { name: /start a set/i }));
    fireEvent.click(await screen.findByRole("button", { name: /hindi/i }));
    fireEvent.click(screen.getByRole("button", { name: /next/i }));

    fireEvent.click(await screen.findByRole("button", { name: /party/i }));
    fireEvent.click(screen.getByRole("button", { name: /next/i }));

    fireEvent.click(screen.getByRole("button", { name: /skip, surprise me/i }));
    fireEvent.click(screen.getByRole("button", { name: /build set/i }));

    await screen.findByText("First Banger");
    await screen.findByText("Second Track");
    await screen.findByText("Third Track");

    // Remove Second Track
    const removeButtons = screen.getAllByRole("button", { name: /^remove$/i });
    fireEvent.click(removeButtons[1]);
    expect(screen.queryByText("Second Track")).not.toBeInTheDocument();

    // Drag-reorder Third Track (index 1) onto First Banger (index 0) and verify edge auto-scroll
    const scrollSpy = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    const rows = screen.getAllByTestId("tonights-set-row");
    fireEvent.dragStart(rows[1]);
    const dragOverEvt = new Event("dragover", { bubbles: true, cancelable: true });
    Object.defineProperty(dragOverEvt, "clientY", { value: 20 });
    rows[0].dispatchEvent(dragOverEvt);
    await waitFor(() => {
      expect(scrollSpy).toHaveBeenCalled();
    });
    expect(scrollSpy.mock.calls.some(([, dy]) => Number(dy) < 0)).toBe(true);
    fireEvent.drop(rows[0]);
    scrollSpy.mockRestore();

    // Request missing song
    fireEvent.change(screen.getByLabelText(/^requested song$/i), {
      target: { value: "Kala Chashma" },
    });
    fireEvent.change(screen.getByLabelText(/requested song link/i), {
      target: { value: "https://www.youtube.com/watch?v=k4yXQkG2s1E" },
    });
    fireEvent.change(screen.getByLabelText(/requested artist/i), {
      target: { value: "Badshah" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^send$/i }));
    await screen.findByText(/request saved/i);

    // Approve and play shows 1-second loader overlay, then sends [song-3, song-1] and mounts /live
    fireEvent.click(screen.getByRole("button", { name: /approve and play/i }));
    expect(screen.getByTestId("approve-loading-overlay")).toBeInTheDocument();

    await waitFor(
      () => {
        const sessionCall = fetchSpy.mock.calls.find(
          ([u, init]) => String(u).endsWith("/api/sessions") && init?.method === "POST",
        );
        expect(sessionCall).toBeDefined();
        const body = JSON.parse(String(sessionCall![1]!.body));
        expect(body.song_ids).toEqual(["song-3", "song-1"]);
      },
      { timeout: 3000 },
    );

    await screen.findByText("Live Screen Mounted", undefined, { timeout: 3000 });
  });
});
