import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { QueueSongItem } from "../api/types";
import { HeartbeatLoader } from "../components/HeartbeatLoader";
import { FAKE_PLAYER_STATES, FakeYTPlayer } from "../engine/fakeYT";
import type { YTPlayerOptions } from "../engine/ytLoader";
import { Live } from "../screens/Live";
import { useSessionStore } from "../store/useSession";
import { ThemeProvider } from "../theme/ThemeProvider";

function makeSong(idx: number): QueueSongItem {
  return {
    id: `hb-song-${idx}`,
    youtube_id: `hbyt000000${idx}`,
    title: `HB Track ${idx}`,
    artists: [`HB Artist ${idx}`],
    hook_start_sec: 30,
    hook_end_sec: 90,
    duration_sec: 200,
    energy: 3,
    vibes: ["Party"],
  };
}

describe("HeartbeatLoader & Live startup gate", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders HOOKLINE wordmark and colored left-to-right ECG wave SVG", () => {
    const { container } = render(
      <HeartbeatLoader title="Jahaan" subtitle="Dropping into Deck A..." />,
    );

    expect(screen.getByRole("heading", { name: /^hookline$/i })).toBeInTheDocument();
    expect(screen.getByText("Jahaan")).toBeInTheDocument();
    expect(screen.getByText("Dropping into Deck A...")).toBeInTheDocument();
    expect(container.querySelector(".hl-ecg-svg")).toBeInTheDocument();
    expect(container.querySelector(".hl-ecg-trace")).toBeInTheDocument();
  });

  it("stays visible on /live while Song 1 is still opening and disappears once playback starts", async () => {
    const players: FakeYTPlayer[] = [];
    class DelayedStartPlayer extends FakeYTPlayer {
      constructor(element: HTMLElement | string, options: YTPlayerOptions = {}) {
        super(element, options);
        this.autoEmitOnLoad = false;
        players.push(this);
      }

      loadVideoById(opts: { videoId: string; startSeconds?: number }): void {
        super.loadVideoById(opts);
        this.state = FAKE_PLAYER_STATES.BUFFERING;
      }
    }
    (window as unknown as { YT: unknown }).YT = {
      Player: DelayedStartPlayer,
      PlayerState: FAKE_PLAYER_STATES,
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ items: [] }), { status: 200 })),
    );

    useSessionStore.getState().setSession({
      sessionId: "ses-hb",
      config: {
        languages: ["Hindi"],
        vibes: ["Party"],
        artists: [],
        energy: "peak",
        crowd: "medium",
      },
      queue: [makeSong(1), makeSong(2)],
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

    expect(screen.getByTestId("live-opening-loader")).toBeInTheDocument();

    // Flush PlayerEngine opening + trigger PLAYING on Deck A
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      players[0]?.triggerState(FAKE_PLAYER_STATES.PLAYING);
      await Promise.resolve();
    });

    expect(screen.queryByTestId("live-opening-loader")).not.toBeInTheDocument();
  });
});
