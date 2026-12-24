import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { useAuthMe } from "../api/auth";
import { useCreateSession, useCreateSet, useUpdateSet } from "../api/sets";
import { useInfiniteSongs } from "../api/songs";
import type { CustomHookOverride, QueueSongItem, Song, WizardConfig } from "../api/types";
import { useArtists, useLanguages, useVibes } from "../api/vibes";
import { AppShell } from "../components/AppShell";
import { Chip } from "../components/Chip";
import { GoogleSignInButton } from "../components/GoogleSignInButton";
import { LoadingDots } from "../components/LoadingDots";
import { MarqueeText } from "../components/MarqueeText";
import { SongRow } from "../components/SongRow";
import { Timeline } from "../components/Timeline";
import { fmtTime } from "../engine/timeline";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { useSessionStore } from "../store/useSession";

interface CuratedEntry {
  song: Song;
  hookStartSec: number;
  hookEndSec: number;
}

function toQueueItem(entry: CuratedEntry): QueueSongItem {
  return {
    id: entry.song.id,
    youtube_id: entry.song.youtube_id,
    title: entry.song.title,
    artists: entry.song.artists,
    hook_start_sec: entry.hookStartSec,
    hook_end_sec: entry.hookEndSec,
    duration_sec: entry.song.duration_sec,
    energy: entry.song.energy,
    vibes: entry.song.vibes,
  };
}

export function Library() {
  const navigate = useNavigate();
  const authMe = useAuthMe();
  const user = authMe.data?.user ?? null;

  const createSet = useCreateSet();
  const updateSet = useUpdateSet();
  const createSession = useCreateSession();
  const setSession = useSessionStore((s) => s.setSession);

  const [builderOpen, setBuilderOpen] = useState(false);
  const [setName, setSetName] = useState("");
  const [savedSetId, setSavedSetId] = useState<string | null>(null);
  const [curatedEntries, setCuratedEntries] = useState<CuratedEntry[]>([]);
  const [editingHookSongId, setEditingHookSongId] = useState<string | null>(null);
  const [builderMsg, setBuilderMsg] = useState("");
  const [builderError, setBuilderError] = useState("");

  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const [language, setLanguage] = useState("");
  const [vibe, setVibe] = useState("");
  const [artist, setArtist] = useState("");
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  const songsQuery = useInfiniteSongs(
    {
      q: debouncedQ || undefined,
      language: language || undefined,
      vibe: vibe || undefined,
      artist: artist || undefined,
      blocked: false,
    },
    20,
  );
  const vibesQuery = useVibes();
  const languagesQuery = useLanguages();
  const artistsQuery = useArtists();

  const vibes = vibesQuery.data?.items ?? [];
  const languages = languagesQuery.data?.items ?? [];
  const artists = artistsQuery.data?.items ?? [];
  const songs = useMemo(
    () => songsQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [songsQuery.data],
  );
  const totalMatching = songsQuery.data?.pages[0]?.total ?? 0;
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = songsQuery;

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !hasNextPage || isFetchingNextPage) return;
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void fetchNextPage();
        }
      },
      { rootMargin: "240px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const selectedIds = new Set(curatedEntries.map((e) => e.song.id));

  const handleToggleSong = (song: Song) => {
    setBuilderMsg("");
    setBuilderError("");
    setCuratedEntries((prev) => {
      if (prev.some((e) => e.song.id === song.id)) {
        if (editingHookSongId === song.id) {
          setEditingHookSongId(null);
        }
        return prev.filter((e) => e.song.id !== song.id);
      }
      return [
        ...prev,
        {
          song,
          hookStartSec: song.hook_start_sec,
          hookEndSec: song.hook_end_sec,
        },
      ];
    });
  };

  const handleHookChange = (songId: string, startSec: number, endSec: number) => {
    setCuratedEntries((prev) =>
      prev.map((entry) =>
        entry.song.id === songId
          ? { ...entry, hookStartSec: startSec, hookEndSec: endSec }
          : entry,
      ),
    );
  };

  const buildCustomHooks = (): Record<string, CustomHookOverride> => {
    const hooks: Record<string, CustomHookOverride> = {};
    for (const entry of curatedEntries) {
      if (
        entry.hookStartSec !== entry.song.hook_start_sec ||
        entry.hookEndSec !== entry.song.hook_end_sec
      ) {
        hooks[entry.song.id] = {
          hook_start_sec: entry.hookStartSec,
          hook_end_sec: entry.hookEndSec,
        };
      }
    }
    return hooks;
  };

  const handleSaveCuratedSet = async (andPlay: boolean) => {
    setBuilderMsg("");
    setBuilderError("");
    if (!user) {
      setBuilderError("Sign in with Google to save your curated set.");
      return;
    }
    if (curatedEntries.length === 0) {
      setBuilderError("Add at least one song from the library first.");
      return;
    }
    const finalName = setName.trim() || `Curated Set (${curatedEntries.length} songs)`;
    const customHooks = buildCustomHooks();
    const songIds = curatedEntries.map((e) => e.song.id);
    const config: WizardConfig = {
      languages: [],
      vibes: [],
      artists: [],
      energy: "peak",
      crowd: "medium",
    };

    try {
      const nextPayload = {
        name: finalName,
        config: {
          ...config,
          source: "curated" as const,
          custom_hooks: customHooks,
        },
        song_ids: songIds,
      };
      const saved = savedSetId
        ? await updateSet.mutateAsync({ id: savedSetId, payload: nextPayload })
        : await createSet.mutateAsync(nextPayload);
      setSavedSetId(saved.id);

      if (andPlay) {
        const queue = curatedEntries.map(toQueueItem);
        const session = await createSession.mutateAsync({
          set_id: saved.id,
          song_ids: songIds,
          config: { ...config },
        });
        setSession({
          sessionId: session.id,
          setId: saved.id,
          config,
          queue,
        });
        navigate("/live");
        return;
      }

      setBuilderMsg(`Saved "${saved.name}" to My sets.`);
    } catch {
      setBuilderError("Could not save curated set. Please try again.");
    }
  };

  return (
    <AppShell>
      <div className="hl-page-head">
        <div>
          <h1 className="hl-page-title">Library</h1>
          <p className="hl-muted-text">
            {songsQuery.data ? `${totalMatching} songs matching` : "Browse catalog tracks"}
          </p>
        </div>
        <div className="hl-inline-row">
          <button
            type="button"
            className={builderOpen ? "hl-secondary-btn" : "hl-primary-btn"}
            onClick={() => setBuilderOpen((open) => !open)}
          >
            {builderOpen ? "Close builder" : "Create set"}
          </button>
        </div>
      </div>

      {builderOpen && (
        <section
          className="hl-panel-card hl-panel-card--raised hl-request-card"
          style={{ marginBottom: "var(--s5)" }}
          aria-label="Curated set builder"
        >
          <div className="hl-page-head" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="hl-request-title">Create your curated set</h2>
              <p className="hl-request-sub">
                Pick any songs below, customize their hook window if you want, and save under your
                account.
              </p>
            </div>
          </div>

          {!user ? (
            <div className="hl-panel-card hl-panel-card--auth" style={{ marginTop: "var(--s2)" }}>
              <p className="hl-request-title">Sign in with Google to save curated sets</p>
              <p className="hl-muted-text" style={{ marginBottom: "var(--s3)" }}>
                Your curated playlists and custom hooks are saved under your account in My sets.
              </p>
              <GoogleSignInButton />
            </div>
          ) : (
            <>
              <div className="hl-inline-row">
                <input
                  type="text"
                  className="hl-input"
                  aria-label="Curated set name"
                  placeholder="Name your curated set (e.g. Late Night Mix)"
                  value={setName}
                  onChange={(e) => setSetName(e.target.value)}
                  style={{ flex: "1 1 260px" }}
                />
                <button
                  type="button"
                  className="hl-secondary-btn"
                  disabled={createSet.isPending || curatedEntries.length === 0}
                  onClick={() => void handleSaveCuratedSet(false)}
                >
                  Save set ({curatedEntries.length})
                </button>
                <button
                  type="button"
                  className="hl-primary-btn"
                  disabled={
                    createSet.isPending || createSession.isPending || curatedEntries.length === 0
                  }
                  onClick={() => void handleSaveCuratedSet(true)}
                >
                  Save &amp; play
                </button>
              </div>

              {builderError && (
                <div className="hl-alert" role="alert">
                  <span>{builderError}</span>
                </div>
              )}
              {builderMsg && (
                <p className="hl-muted-text" role="status">
                  {builderMsg}
                </p>
              )}

              {curatedEntries.length === 0 ? (
                <p className="hl-muted-text">
                  Click <strong>+ Add</strong> on any song below to add it to your curated playlist.
                </p>
              ) : (
                <div className="hl-song-list">
                  {curatedEntries.map((entry, idx) => {
                    const isEditing = editingHookSongId === entry.song.id;
                    return (
                      <article
                        key={entry.song.id}
                        className="hl-song-row"
                        style={{ flexDirection: "column", alignItems: "stretch" }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "var(--s3)",
                            flexWrap: "wrap",
                          }}
                        >
                          <div className="hl-song-main">
                            <div className="hl-song-title-line">
                              <span className="hl-mono hl-muted-text">#{idx + 1}</span>
                              <h3 className="hl-song-title">
                                <MarqueeText text={entry.song.title} />
                              </h3>
                            </div>
                            <p className="hl-song-meta">
                              {entry.song.artists.join(", ")} · Hook{" "}
                              <span className="hl-mono">
                                {fmtTime(entry.hookStartSec)} → {fmtTime(entry.hookEndSec)}
                              </span>
                            </p>
                          </div>
                          <div className="hl-song-actions">
                            <button
                              type="button"
                              className="hl-secondary-btn"
                              onClick={() =>
                                setEditingHookSongId(isEditing ? null : entry.song.id)
                              }
                            >
                              {isEditing ? "Done hook" : "Edit hook"}
                            </button>
                            <button
                              type="button"
                              className="hl-ghost-btn"
                              onClick={() => handleToggleSong(entry.song)}
                            >
                              Remove
                            </button>
                          </div>
                        </div>

                        {isEditing && (
                          <div style={{ marginTop: "var(--s3)" }}>
                            <Timeline
                              youtubeId={entry.song.youtube_id}
                              durationSec={entry.song.duration_sec}
                              positionSec={entry.hookStartSec}
                              hookStartSec={entry.hookStartSec}
                              hookEndSec={entry.hookEndSec}
                              onChangeHook={(start, end) =>
                                handleHookChange(entry.song.id, start, end)
                              }
                            />
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {vibes.length > 0 && (
        <div className="hl-chip-group" role="group" aria-label="Sort by category">
          <Chip label="All categories" selected={vibe === ""} onClick={() => setVibe("")} />
          {vibes.map((item) => (
            <Chip
              key={item.id}
              label={`${item.name} (${item.song_count})`}
              selected={vibe === item.name}
              onClick={() => setVibe(vibe === item.name ? "" : item.name)}
            />
          ))}
        </div>
      )}

      <section className="hl-filters" aria-label="Filter songs">
        <input
          type="search"
          aria-label="Search songs"
          placeholder="Search title or artist..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          aria-label="Filter by language"
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
        >
          <option value="">All languages</option>
          {languages.map((item) => (
            <option key={item.language} value={item.language}>
              {item.language} ({item.song_count})
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by vibe"
          value={vibe}
          onChange={(e) => setVibe(e.target.value)}
        >
          <option value="">All categories</option>
          {vibes.map((item) => (
            <option key={item.id} value={item.name}>
              {item.name} ({item.song_count})
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by artist"
          value={artist}
          onChange={(e) => setArtist(e.target.value)}
        >
          <option value="">All artists</option>
          {artists.map((item) => (
            <option key={item.id} value={item.name}>
              {item.name} ({item.song_count})
            </option>
          ))}
        </select>
      </section>

      {songsQuery.isError && (
        <div className="hl-alert" role="alert">
          <span>Could not load songs.</span>
          <button
            type="button"
            className="hl-secondary-btn"
            onClick={() => void songsQuery.refetch()}
          >
            Retry
          </button>
        </div>
      )}

      {songsQuery.isLoading ? (
        <LoadingDots label="Digging through the crate..." />
      ) : songs.length === 0 ? (
        <div className="hl-empty">
          <p>No songs found matching these filters.</p>
        </div>
      ) : (
        <>
          {songsQuery.isFetching && !isFetchingNextPage && (
            <LoadingDots label="Updating results..." compact />
          )}
          <div className="hl-song-list">
            {songs.map((song) => (
              <SongRow
                key={song.id}
                song={song}
                readOnly
                onToggleSelect={builderOpen && user ? handleToggleSong : undefined}
                selected={selectedIds.has(song.id)}
              />
            ))}
          </div>
          {hasNextPage && (
            <div ref={loadMoreRef} className="hl-load-more-wrap">
              {isFetchingNextPage ? (
                <LoadingDots label="Loading more songs..." compact />
              ) : (
                <button
                  type="button"
                  className="hl-secondary-btn"
                  onClick={() => void fetchNextPage()}
                >
                  Load more songs ({songs.length} / {totalMatching})
                </button>
              )}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
