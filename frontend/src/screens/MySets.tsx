import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { useAuthMe } from "../api/auth";
import { apiFetch } from "../api/client";
import { useCreateSession, useDeleteSet, useSets, useUpdateSet } from "../api/sets";
import { useSettings, useUpdateSettings } from "../api/settings";
import type { SavedSetDetail, SavedSetSummary, WizardConfig } from "../api/types";
import { AppShell } from "../components/AppShell";
import { GoogleSignInButton } from "../components/GoogleSignInButton";
import { LoadingDots } from "../components/LoadingDots";
import { MarqueeText } from "../components/MarqueeText";
import { useSessionStore } from "../store/useSession";

export function MySets() {
  const navigate = useNavigate();
  const authMe = useAuthMe();
  const user = authMe.data?.user ?? null;

  const setsQuery = useSets(Boolean(user));
  const settingsQuery = useSettings();
  const updateSet = useUpdateSet();
  const deleteSet = useDeleteSet();
  const createSession = useCreateSession();
  const updateSettings = useUpdateSettings();
  const setSession = useSessionStore((s) => s.setSession);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [editingName, setEditingName] = useState(false);
  const [displayNameInput, setDisplayNameInput] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const handleOpenSet = async (saved: SavedSetSummary) => {
    setErrorMsg("");
    try {
      const detail = await apiFetch<SavedSetDetail>(`/api/sets/${saved.id}`);
      if (detail.items.length === 0) {
        setErrorMsg("All songs in this set were deleted from your library.");
        return;
      }
      const config: WizardConfig = {
        languages: detail.config.languages ?? [],
        vibes: detail.config.vibes ?? [],
        artists: detail.config.artists ?? [],
        energy: detail.config.energy ?? "peak",
        crowd: detail.config.crowd ?? "medium",
      };
      const customHooks = detail.config.custom_hooks ?? {};
      const itemsWithCustomHooks = detail.items.map((item) => {
        const override = customHooks[item.id];
        if (!override) return item;
        return {
          ...item,
          hook_start_sec: override.hook_start_sec,
          hook_end_sec: override.hook_end_sec,
        };
      });
      const session = await createSession.mutateAsync({
        set_id: detail.id,
        song_ids: itemsWithCustomHooks.map((item) => item.id),
        config: { ...config },
      });
      setSession({
        sessionId: session.id,
        setId: detail.id,
        config,
        queue: itemsWithCustomHooks,
      });
      navigate("/live");
    } catch {
      setErrorMsg("Could not open saved set.");
    }
  };

  const handleSaveRename = async (event: React.FormEvent, id: string) => {
    event.preventDefault();
    if (!renameText.trim()) return;
    await updateSet.mutateAsync({ id, payload: { name: renameText.trim() } });
    setRenamingId(null);
    setRenameText("");
  };

  const handleSaveDisplayName = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!displayNameInput.trim() || !settingsQuery.data) return;
    await updateSettings.mutateAsync({
      ...settingsQuery.data,
      display_name: displayNameInput.trim(),
    });
    setEditingName(false);
  };

  const sets = setsQuery.data?.items ?? [];
  const displayName = settingsQuery.data?.display_name ?? "Local DJ";

  return (
    <AppShell>
      <div className="hl-page-head">
        <div>
          <h1 className="hl-title">My sets</h1>
          <div className="hl-inline-row">
            <span className="hl-muted-text">DJ: {displayName}</span>
            {!editingName ? (
              <button
                type="button"
                className="hl-ghost-btn"
                onClick={() => {
                  setDisplayNameInput(displayName);
                  setEditingName(true);
                }}
              >
                Edit name
              </button>
            ) : (
              <form className="hl-inline-row" onSubmit={handleSaveDisplayName}>
                <input
                  type="text"
                  className="hl-input"
                  aria-label="DJ display name"
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                />
                <button type="submit" className="hl-secondary-btn">
                  Save name
                </button>
              </form>
            )}
          </div>
        </div>
        <div className="hl-inline-row">
          <Link to="/" className="hl-primary-btn">
            New set
          </Link>
        </div>
      </div>

      {errorMsg && (
        <div className="hl-alert" role="alert">
          <span>{errorMsg}</span>
        </div>
      )}

      {!user ? (
        <section className="hl-panel-card hl-panel-card--auth" aria-label="Sign in with Google">
          <p className="hl-request-title">Sign in with Google to view your saved sets</p>
          <p className="hl-muted-text" style={{ marginBottom: "var(--s4)" }}>
            Anyone can run sets live without logging in. Sign in with Google when you want to save
            sets or reopen your saved sets.
          </p>
          <GoogleSignInButton />
        </section>
      ) : (
        <>
          <p className="hl-muted-text">
            Signed in as {user.name} ({user.email})
          </p>

          {setsQuery.isError && (
            <div className="hl-alert" role="alert">
              <span>Could not load saved sets.</span>
              <button
                type="button"
                className="hl-secondary-btn"
                onClick={() => void setsQuery.refetch()}
              >
                Retry
              </button>
            </div>
          )}

          {setsQuery.isLoading ? (
            <LoadingDots label="Loading your saved sets..." />
          ) : (
            (() => {
              const curatedSets = sets.filter((s) => s.config?.source === "curated");
              const generatedSets = sets.filter((s) => s.config?.source !== "curated");
              const renderSetList = (list: SavedSetSummary[]) => (
                <div className="hl-song-list">
                  {list.map((saved) => {
                    const langs = saved.config.languages ?? [];
                    const vibes = saved.config.vibes ?? [];
                    return (
                      <article key={saved.id} className="hl-song-row">
                        <div className="hl-song-main">
                          {renamingId === saved.id ? (
                            <form
                              className="hl-inline-row"
                              onSubmit={(e) => handleSaveRename(e, saved.id)}
                            >
                              <input
                                type="text"
                                aria-label="New set name"
                                value={renameText}
                                onChange={(e) => setRenameText(e.target.value)}
                                required
                              />
                              <button type="submit" className="hl-primary-btn">
                                Save
                              </button>
                              <button
                                type="button"
                                className="hl-ghost-btn"
                                onClick={() => setRenamingId(null)}
                              >
                                Cancel
                              </button>
                            </form>
                          ) : (
                            <>
                              <h3 className="hl-song-title">
                                <MarqueeText text={saved.name} />
                              </h3>
                              <p className="hl-song-meta">
                                {new Date(saved.created_at).toLocaleDateString()} ·{" "}
                                {saved.song_count} songs
                                {langs.length > 0 ? ` · ${langs.join(", ")}` : ""}
                                {vibes.length > 0 ? ` · ${vibes.join(", ")}` : ""}
                              </p>
                            </>
                          )}
                        </div>
                        <div className="hl-song-actions">
                          <button
                            type="button"
                            className="hl-primary-btn"
                            onClick={() => handleOpenSet(saved)}
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            className="hl-secondary-btn"
                            onClick={() => {
                              setRenamingId(saved.id);
                              setRenameText(saved.name);
                            }}
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            className="hl-ghost-btn"
                            onClick={() => deleteSet.mutate(saved.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              );

              return (
                <div style={{ display: "flex", flexDirection: "column", gap: "var(--s6)" }}>
                  <section aria-labelledby="curated-sets-heading">
                    <h2 id="curated-sets-heading" className="hl-request-title">
                      Curated sets
                    </h2>
                    {curatedSets.length === 0 ? (
                      <div className="hl-empty">
                        <p>
                          No curated sets yet. Open <Link to="/library">Library</Link> and click{" "}
                          <strong>Create set</strong> to build your own playlist.
                        </p>
                      </div>
                    ) : (
                      renderSetList(curatedSets)
                    )}
                  </section>

                  <section aria-labelledby="generated-sets-heading">
                    <h2 id="generated-sets-heading" className="hl-request-title">
                      Generated sets
                    </h2>
                    {generatedSets.length === 0 ? (
                      <div className="hl-empty">
                        <p>
                          No generated sets yet. Finish a set or save one from{" "}
                          <Link to="/">Set Wizard</Link> to replay it anytime.
                        </p>
                      </div>
                    ) : (
                      renderSetList(generatedSets)
                    )}
                  </section>
                </div>
              );
            })()
          )}
        </>
      )}
    </AppShell>
  );
}
