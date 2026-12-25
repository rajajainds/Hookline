import { useRef, useState } from "react";

import { useAdminLogin, useAdminLogout, useAuthConfig, useAuthMe } from "../api/auth";
import { ApiError } from "../api/client";
import {
  exportLibrary,
  useDeleteSong,
  useImportLibrary,
  useRequests,
  useSetSongBlocked,
  useSongs,
  useUpdateRequestStatus,
} from "../api/songs";
import type { RequestStatus, Song } from "../api/types";
import {
  useArtists,
  useCreateVibe,
  useDeleteVibe,
  useLanguages,
  useUpdateVibe,
  useVibes,
} from "../api/vibes";
import { useImportPlaylist } from "../api/youtube";
import { AppShell } from "../components/AppShell";
import { Chip } from "../components/Chip";
import { Modal } from "../components/Modal";
import { SongRow } from "../components/SongRow";
import { AddSongDialog } from "./AddSongDialog";
import { AdminHookModal } from "./AdminHookModal";

export function Admin() {
  const authMe = useAuthMe();
  const authConfig = useAuthConfig();
  const adminLogin = useAdminLogin();
  const adminLogout = useAdminLogout();
  const isAdmin = authMe.data?.is_admin ?? false;
  const adminConfigured = authConfig.data?.admin_configured ?? true;

  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");

  const [tab, setTab] = useState<"songs" | "categories" | "requests">("songs");
  const [q, setQ] = useState("");
  const [language, setLanguage] = useState("");
  const [vibe, setVibe] = useState("");
  const [artist, setArtist] = useState("");
  const [blockedOnly, setBlockedOnly] = useState(false);
  const [needsTuningOnly, setNeedsTuningOnly] = useState(false);

  const [targetCategory, setTargetCategory] = useState("Party");
  const [newCategoryName, setNewCategoryName] = useState("");
  const [renamingVibeId, setRenamingVibeId] = useState<string | null>(null);
  const [renameVibeText, setRenameVibeText] = useState("");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingSong, setEditingSong] = useState<Song | null>(null);
  const [hookEditingSong, setHookEditingSong] = useState<Song | null>(null);
  const [prefillTitle, setPrefillTitle] = useState("");
  const [prefillArtist, setPrefillArtist] = useState("");
  const [prefillUrl, setPrefillUrl] = useState("");
  const [defaultVibes, setDefaultVibes] = useState<string[]>([]);

  const [playlistModalOpen, setPlaylistModalOpen] = useState(false);
  const [playlistUrl, setPlaylistUrl] = useState("");
  const [playlistLanguage, setPlaylistLanguage] = useState("Hindi");
  const [playlistVibe, setPlaylistVibe] = useState("Party");
  const [statusBanner, setStatusBanner] = useState("");

  const importFileRef = useRef<HTMLInputElement | null>(null);

  const songsQuery = useSongs({
    q: q || undefined,
    language: language || undefined,
    vibe: vibe || undefined,
    artist: artist || undefined,
    blocked: blockedOnly ? true : undefined,
    needs_tuning: needsTuningOnly ? true : undefined,
  });
  const vibesQuery = useVibes();
  const languagesQuery = useLanguages();
  const artistsQuery = useArtists();
  const requestsQuery = useRequests();

  const deleteSong = useDeleteSong();
  const setSongBlocked = useSetSongBlocked();
  const updateRequestStatus = useUpdateRequestStatus();
  const importPlaylist = useImportPlaylist();
  const importLibrary = useImportLibrary();
  const createVibe = useCreateVibe();
  const updateVibe = useUpdateVibe();
  const deleteVibe = useDeleteVibe();

  const vibes = vibesQuery.data?.items ?? [];
  const languages = languagesQuery.data?.items ?? [];
  const artists = artistsQuery.data?.items ?? [];
  const songs = songsQuery.data?.items ?? [];
  const requests = requestsQuery.data?.items ?? [];

  const handleUnlock = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoginError("");
    try {
      await adminLogin.mutateAsync(password);
      setPassword("");
    } catch (err) {
      setLoginError(err instanceof ApiError ? err.message : "Could not verify admin password.");
    }
  };

  const openAddIntoCategory = (categoryName: string) => {
    setEditingSong(null);
    setPrefillTitle("");
    setPrefillArtist("");
    setPrefillUrl("");
    setDefaultVibes(categoryName ? [categoryName] : []);
    setDialogOpen(true);
  };

  const openEdit = (song: Song) => {
    setEditingSong(song);
    setDefaultVibes([]);
    setDialogOpen(true);
  };

  const handleCreateCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = newCategoryName.trim();
    if (!cleaned) return;
    try {
      const created = await createVibe.mutateAsync({ name: cleaned });
      setTargetCategory(created.name);
      setNewCategoryName("");
      setStatusBanner(`Category "${created.name}" created.`);
    } catch (err) {
      setStatusBanner(err instanceof ApiError ? err.message : "Could not create category.");
    }
  };

  const handleRenameCategory = async (event: React.FormEvent, id: string) => {
    event.preventDefault();
    const cleaned = renameVibeText.trim();
    if (!cleaned) return;
    try {
      const updated = await updateVibe.mutateAsync({ id, name: cleaned });
      setRenamingVibeId(null);
      setRenameVibeText("");
      setStatusBanner(`Category renamed to "${updated.name}".`);
    } catch (err) {
      setStatusBanner(err instanceof ApiError ? err.message : "Could not rename category.");
    }
  };

  const handleDeleteCategory = async (id: string, name: string) => {
    try {
      await deleteVibe.mutateAsync(id);
      if (targetCategory === name) {
        setTargetCategory("Party");
      }
      setStatusBanner(`Category "${name}" deleted.`);
    } catch (err) {
      setStatusBanner(err instanceof ApiError ? err.message : "Could not delete category.");
    }
  };

  const handleExport = async () => {
    try {
      const bundle = await exportLibrary();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "hookline-backup.json";
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setStatusBanner(err instanceof ApiError ? err.message : "Export failed.");
    }
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const summary = await importLibrary.mutateAsync(JSON.parse(text));
      setStatusBanner(
        `Imported ${summary.songs_created} new songs (${summary.songs_updated} updated), ${summary.sets_created} sets.`,
      );
    } catch (err) {
      setStatusBanner(err instanceof ApiError ? err.message : "Could not import backup JSON.");
    }
    event.target.value = "";
  };

  const handlePlaylistSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const res = await importPlaylist.mutateAsync({
        url: playlistUrl,
        language: playlistLanguage,
        vibes: [playlistVibe],
      });
      setPlaylistModalOpen(false);
      setPlaylistUrl("");
      setStatusBanner(
        `Imported ${res.imported} draft songs into ${playlistVibe} (${res.skipped} skipped).`,
      );
    } catch (err) {
      setStatusBanner(err instanceof ApiError ? err.message : "Playlist import failed.");
    }
  };

  if (!isAdmin) {
    return (
      <AppShell>
        <div className="hl-page-head">
          <div>
            <h1 className="hl-page-title">Admin panel</h1>
            <p className="hl-muted-text">
              Enter your secret password to add songs directly to categories and manage the library.
            </p>
          </div>
        </div>

        <section className="hl-panel-card hl-admin-gate" aria-label="Admin password login">
          {!adminConfigured && (
            <div className="hl-alert" role="status">
              <span>
                Admin password is not configured yet. Set <code>ADMIN_PASSWORD</code> in{" "}
                <code>backend/.env</code> and restart the backend.
              </span>
            </div>
          )}
          <form className="hl-form" onSubmit={handleUnlock}>
            <div className="hl-field">
              <label htmlFor="admin-secret-password">Secret password</label>
              <input
                id="admin-secret-password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your secret admin password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {loginError && (
              <p className="hl-error-text" role="alert">
                {loginError}
              </p>
            )}
            <div className="hl-inline-row">
              <button type="submit" className="hl-primary-btn" disabled={adminLogin.isPending}>
                {adminLogin.isPending ? "Unlocking..." : "Unlock admin panel"}
              </button>
            </div>
          </form>
        </section>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="hl-page-head">
        <div>
          <h1 className="hl-page-title">Admin panel</h1>
          <p className="hl-muted-text">
            {songsQuery.data
              ? `${songsQuery.data.total} catalog tracks`
              : "Manage catalog & categories"}
          </p>
        </div>
        <div className="hl-inline-row">
          <button
            type="button"
            className="hl-secondary-btn"
            onClick={() => {
              setPlaylistVibe(targetCategory || "Party");
              setPlaylistModalOpen(true);
            }}
          >
            Import playlist
          </button>
          <button type="button" className="hl-secondary-btn" onClick={handleExport}>
            Export JSON
          </button>
          <button
            type="button"
            className="hl-secondary-btn"
            onClick={() => importFileRef.current?.click()}
          >
            Import JSON
          </button>
          <input
            ref={importFileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={handleImportFile}
          />
          <button type="button" className="hl-primary-btn" onClick={() => openAddIntoCategory("")}>
            Add song
          </button>
          <button
            type="button"
            className="hl-ghost-btn"
            onClick={() => adminLogout.mutate()}
            disabled={adminLogout.isPending}
          >
            Lock admin
          </button>
        </div>
      </div>

      {statusBanner && (
        <div className="hl-alert" role="status">
          <span>{statusBanner}</span>
          <button type="button" className="hl-ghost-btn" onClick={() => setStatusBanner("")}>
            Dismiss
          </button>
        </div>
      )}

      <section className="hl-panel-card hl-admin-quick" aria-label="Direct add song to category">
        <div className="hl-page-head">
          <div>
            <p className="hl-request-title">Add song directly to a category</p>
            <p className="hl-muted-text">
              Pick a vibe category below, or create a new one, then add a YouTube track straight
              into it.
            </p>
          </div>
          <button
            type="button"
            className="hl-primary-btn"
            onClick={() => openAddIntoCategory(targetCategory)}
          >
            Add song to {targetCategory || "category"}
          </button>
        </div>
        <div className="hl-chip-group" role="group" aria-label="Target category">
          {vibes.map((item) => (
            <Chip
              key={item.id}
              label={`${item.name} (${item.song_count})`}
              selected={targetCategory === item.name}
              onClick={() => setTargetCategory(item.name)}
            />
          ))}
        </div>
        <form className="hl-inline-row" onSubmit={handleCreateCategory}>
          <label htmlFor="admin-new-category" className="hl-sr-only">
            New category name
          </label>
          <input
            id="admin-new-category"
            type="text"
            className="hl-input"
            placeholder="New category name (e.g. Bollywood 2000s)..."
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
          />
          <button type="submit" className="hl-secondary-btn" disabled={createVibe.isPending}>
            Create category
          </button>
        </form>
      </section>

      <div className="hl-tabs" role="tablist" aria-label="Admin sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "songs"}
          className={tab === "songs" ? "hl-tab hl-tab--active" : "hl-tab"}
          onClick={() => setTab("songs")}
        >
          Songs ({songsQuery.data?.total ?? 0})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "categories"}
          className={tab === "categories" ? "hl-tab hl-tab--active" : "hl-tab"}
          onClick={() => setTab("categories")}
        >
          Categories ({vibes.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "requests"}
          className={tab === "requests" ? "hl-tab hl-tab--active" : "hl-tab"}
          onClick={() => setTab("requests")}
        >
          Requests ({requests.length})
        </button>
      </div>

      {tab === "songs" && (
        <>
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
              <option value="">All vibes</option>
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
            <label className="hl-checkbox">
              <input
                type="checkbox"
                checked={blockedOnly}
                onChange={(e) => setBlockedOnly(e.target.checked)}
              />
              Blocked
            </label>
            <label className="hl-checkbox">
              <input
                type="checkbox"
                checked={needsTuningOnly}
                onChange={(e) => setNeedsTuningOnly(e.target.checked)}
              />
              Needs tuning
            </label>
          </section>

          {songs.length === 0 ? (
            <div className="hl-empty">
              <p>No songs matching filters. Add a song into a category above.</p>
            </div>
          ) : (
            <div className="hl-song-list">
              {songs.map((song) => (
                <SongRow
                  key={song.id}
                  song={song}
                  onEdit={openEdit}
                  onEditHook={(target) => setHookEditingSong(target)}
                  onDelete={(target) => deleteSong.mutate(target.id)}
                  onToggleBlocked={(target) =>
                    setSongBlocked.mutate({ id: target.id, blocked: !target.is_blocked })
                  }
                />
              ))}
            </div>
          )}
        </>
      )}

      {tab === "categories" && (
        <section aria-label="Manage categories" className="hl-song-list">
          {vibes.map((item) => (
            <article key={item.id} className="hl-song-row">
              <div className="hl-song-main">
                {renamingVibeId === item.id ? (
                  <form
                    className="hl-inline-row"
                    onSubmit={(e) => handleRenameCategory(e, item.id)}
                  >
                    <input
                      type="text"
                      aria-label="Category name"
                      value={renameVibeText}
                      onChange={(e) => setRenameVibeText(e.target.value)}
                      required
                    />
                    <button type="submit" className="hl-primary-btn">
                      Save
                    </button>
                    <button
                      type="button"
                      className="hl-ghost-btn"
                      onClick={() => setRenamingVibeId(null)}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="hl-song-title-line">
                      <h2 className="hl-song-title">{item.name}</h2>
                      {item.is_builtin && <span className="hl-badge">Built-in</span>}
                    </div>
                    <p className="hl-song-meta">
                      {item.song_count} playable songs · slug <code>{item.slug}</code>
                    </p>
                  </>
                )}
              </div>
              <div className="hl-song-actions">
                <button
                  type="button"
                  className="hl-primary-btn"
                  onClick={() => openAddIntoCategory(item.name)}
                >
                  Add song
                </button>
                {!item.is_builtin && (
                  <>
                    <button
                      type="button"
                      className="hl-secondary-btn"
                      onClick={() => {
                        setRenamingVibeId(item.id);
                        setRenameVibeText(item.name);
                      }}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className="hl-ghost-btn"
                      onClick={() => handleDeleteCategory(item.id, item.name)}
                    >
                      Delete
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </section>
      )}

      {tab === "requests" && (
        <section aria-label="Triage song requests">
          {requests.length === 0 ? (
            <div className="hl-empty">
              <p>No missing song requests yet.</p>
            </div>
          ) : (
            <div className="hl-song-list">
              {requests.map((req) => (
                <article key={req.id} className="hl-song-row">
                  <div className="hl-song-main">
                    <div className="hl-song-title-line">
                      <h3 className="hl-song-title">{req.title_text}</h3>
                      <span
                        className={req.status === "open" ? "hl-badge hl-badge--sun" : "hl-badge"}
                      >
                        {req.status}
                      </span>
                    </div>
                    {req.artist_text && <p className="hl-song-meta">{req.artist_text}</p>}
                    {req.song_url && (
                      <p className="hl-song-meta">
                        <a
                          href={req.song_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hl-request-link"
                        >
                          {req.song_url}
                        </a>
                      </p>
                    )}
                  </div>
                  <div className="hl-song-actions">
                    <button
                      type="button"
                      className="hl-secondary-btn"
                      onClick={() => {
                        setEditingSong(null);
                        setPrefillTitle(req.title_text);
                        setPrefillArtist(req.artist_text ?? "");
                        setPrefillUrl(req.song_url ?? "");
                        setDefaultVibes(targetCategory ? [targetCategory] : []);
                        setDialogOpen(true);
                      }}
                    >
                      Add song
                    </button>
                    {(["open", "added", "dismissed"] as RequestStatus[]).map((statusVal) => (
                      <button
                        key={statusVal}
                        type="button"
                        className="hl-ghost-btn"
                        disabled={req.status === statusVal}
                        onClick={() =>
                          updateRequestStatus.mutate({ id: req.id, status: statusVal })
                        }
                      >
                        {statusVal}
                      </button>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      <AddSongDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        availableVibes={vibes}
        editingSong={editingSong}
        prefillTitle={prefillTitle}
        prefillArtist={prefillArtist}
        prefillUrl={prefillUrl}
        defaultVibes={defaultVibes}
      />

      <AdminHookModal
        song={hookEditingSong}
        onClose={() => setHookEditingSong(null)}
        onSaved={(msg) => setStatusBanner(msg)}
      />

      <Modal
        open={playlistModalOpen}
        title="Import YouTube playlist"
        onClose={() => setPlaylistModalOpen(false)}
      >
        <form className="hl-form" onSubmit={handlePlaylistSubmit}>
          <div className="hl-field">
            <label htmlFor="admin-playlist-url-input">Playlist link</label>
            <input
              id="admin-playlist-url-input"
              type="text"
              value={playlistUrl}
              onChange={(e) => setPlaylistUrl(e.target.value)}
              placeholder="https://music.youtube.com/playlist?list=..."
              required
            />
          </div>
          <div className="hl-form-grid">
            <div className="hl-field">
              <label htmlFor="admin-playlist-language-input">Language</label>
              <input
                id="admin-playlist-language-input"
                type="text"
                value={playlistLanguage}
                onChange={(e) => setPlaylistLanguage(e.target.value)}
                required
              />
            </div>
            <div className="hl-field">
              <label htmlFor="admin-playlist-vibe-select">Category (Vibe)</label>
              <select
                id="admin-playlist-vibe-select"
                value={playlistVibe}
                onChange={(e) => setPlaylistVibe(e.target.value)}
              >
                {vibes.map((v) => (
                  <option key={v.id} value={v.name}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="hl-modal-footer">
            <button
              type="button"
              className="hl-ghost-btn"
              onClick={() => setPlaylistModalOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="hl-primary-btn" disabled={importPlaylist.isPending}>
              {importPlaylist.isPending ? "Importing..." : "Import playlist"}
            </button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
