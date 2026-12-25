import { useEffect, useRef, useState } from "react";

import { ApiError } from "../api/client";
import { useCreateSong, useUpdateSong } from "../api/songs";
import type { Song, SongCreatePayload, Vibe } from "../api/types";
import { useCreateVibe } from "../api/vibes";
import { useResolveYouTube } from "../api/youtube";
import { Chip } from "../components/Chip";
import { Modal } from "../components/Modal";
import { fmtTime, parseTime, suggestDefaultHook } from "../engine/timeline";
import { loadYouTubeIframeAPI, type YTPlayerLike } from "../engine/ytLoader";

interface AddSongDialogProps {
  open: boolean;
  onClose: () => void;
  availableVibes: Vibe[];
  editingSong?: Song | null;
  prefillTitle?: string;
  prefillArtist?: string;
  prefillUrl?: string;
  defaultVibes?: string[];
}

function cleanChannelName(channel: string | null): string {
  if (!channel) return "";
  return channel.replace(/\s*-\s*Topic$/, "").trim();
}

function extractVideoIdFallback(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
    const v = parsed.searchParams.get("v");
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (parsed.hostname.includes("youtu.be") && parts[0] && /^[A-Za-z0-9_-]{11}$/.test(parts[0])) {
      return parts[0];
    }
    if (parts[1] && /^[A-Za-z0-9_-]{11}$/.test(parts[1])) return parts[1];
  } catch {
    return null;
  }
  return null;
}

export function AddSongDialog({
  open,
  onClose,
  availableVibes,
  editingSong = null,
  prefillTitle = "",
  prefillArtist = "",
  prefillUrl = "",
  defaultVibes = [],
}: AddSongDialogProps) {
  const isEditing = Boolean(editingSong);
  const resolveMutation = useResolveYouTube();
  const createSong = useCreateSong();
  const updateSong = useUpdateSong();
  const createVibe = useCreateVibe();

  const [urlInput, setUrlInput] = useState("");
  const [youtubeId, setYoutubeId] = useState("");
  const [title, setTitle] = useState("");
  const [artistsText, setArtistsText] = useState("");
  const [language, setLanguage] = useState("");
  const [durationSec, setDurationSec] = useState("");
  const [hookStartText, setHookStartText] = useState("0:00");
  const [hookEndText, setHookEndText] = useState("1:00");
  const [energy, setEnergy] = useState<1 | 2 | 3>(2);
  const [selectedVibes, setSelectedVibes] = useState<string[]>([]);
  const [embeddable, setEmbeddable] = useState(true);
  const [isBlocked, setIsBlocked] = useState(false);
  const [customVibeInput, setCustomVibeInput] = useState("");
  const [resolveNote, setResolveNote] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");
  const [duplicateId, setDuplicateId] = useState<string | null>(null);

  const [previewPlaying, setPreviewPlaying] = useState(false);
  const previewHostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerLike | null>(null);
  const hookEditedRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    hookEditedRef.current = Boolean(editingSong);
    setFieldErrors({});
    setFormError("");
    setDuplicateId(null);
    setResolveNote("");
    if (editingSong) {
      setUrlInput(`https://www.youtube.com/watch?v=${editingSong.youtube_id}`);
      setYoutubeId(editingSong.youtube_id);
      setTitle(editingSong.title);
      setArtistsText(editingSong.artists.join(", "));
      setLanguage(editingSong.language);
      setDurationSec(String(editingSong.duration_sec));
      setHookStartText(fmtTime(editingSong.hook_start_sec));
      setHookEndText(fmtTime(editingSong.hook_end_sec));
      setEnergy(editingSong.energy);
      setSelectedVibes(editingSong.vibes);
      setEmbeddable(editingSong.embeddable);
      setIsBlocked(editingSong.is_blocked);
    } else {
      const extracted = prefillUrl ? extractVideoIdFallback(prefillUrl) : null;
      setUrlInput(prefillUrl);
      setYoutubeId(extracted ?? "");
      setTitle(prefillTitle);
      setArtistsText(prefillArtist);
      setLanguage("");
      setDurationSec("");
      setHookStartText("0:00");
      setHookEndText("1:00");
      setEnergy(2);
      setSelectedVibes(defaultVibes);
      setEmbeddable(true);
      setIsBlocked(false);
    }
  }, [open, editingSong, prefillTitle, prefillArtist, prefillUrl, defaultVibes]);

  useEffect(() => {
    if (!open || !youtubeId || !previewHostRef.current) return;
    let cancelled = false;
    const host = previewHostRef.current;

    void loadYouTubeIframeAPI()
      .then((YT) => {
        if (cancelled || !previewHostRef.current) return;
        playerRef.current?.destroy();
        host.innerHTML = "";
        const slot = document.createElement("div");
        slot.className = "hl-deck-yt-slot";
        host.appendChild(slot);
        playerRef.current = new YT.Player(slot, {
          videoId: youtubeId,
          width: 240,
          height: 200,
          playerVars: {
            controls: 1,
            rel: 0,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: ({ target }) => {
              if (cancelled) return;
              target.setPlaybackQuality?.("small");
              target.cueVideoById(youtubeId);
              const playerDuration = Math.round(target.getDuration() || 0);
              if (playerDuration > 0 && !durationSec) {
                setDurationSec(String(playerDuration));
                if (!hookEditedRef.current) {
                  const def = suggestDefaultHook(playerDuration);
                  setHookStartText(fmtTime(def.start));
                  setHookEndText(fmtTime(def.end));
                }
              }
              const data = target.getVideoData();
              if (!title && data?.title) {
                setTitle(data.title);
              }
              if (!artistsText && data?.author) {
                setArtistsText(cleanChannelName(data.author));
              }
            },
            onStateChange: ({ data }) => {
              if (!cancelled) {
                setPreviewPlaying(data === 1);
              }
            },
          },
        });
      })
      .catch(() => {
        setResolveNote("Preview player unavailable; manual entry still works.");
      });

    return () => {
      cancelled = true;
      setPreviewPlaying(false);
      playerRef.current?.destroy();
      playerRef.current = null;
      host.innerHTML = "";
    };
  }, [open, youtubeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleResolve = async () => {
    setFieldErrors({});
    setFormError("");
    setResolveNote("");
    setDuplicateId(null);

    try {
      const resolved = await resolveMutation.mutateAsync(urlInput);
      if (resolved.kind === "playlist") {
        setFieldErrors({
          url: "Paste a single song link here (use Playlist Import for playlists).",
        });
        return;
      }
      if (resolved.youtube_id) {
        setYoutubeId(resolved.youtube_id);
      }
      if (resolved.title) setTitle(resolved.title);
      if (resolved.channel) setArtistsText(cleanChannelName(resolved.channel));
      if (resolved.embeddable !== null) setEmbeddable(resolved.embeddable);
      if (resolved.duration_sec && resolved.duration_sec > 0) {
        setDurationSec(String(resolved.duration_sec));
        if (!hookEditedRef.current) {
          const def = suggestDefaultHook(resolved.duration_sec);
          setHookStartText(fmtTime(def.start));
          setHookEndText(fmtTime(def.end));
        }
      }
      setResolveNote(`Resolved via ${resolved.provider}`);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fields.url) {
          setFieldErrors({ url: err.fields.url });
          return;
        }
        const fallbackId = extractVideoIdFallback(urlInput);
        if (fallbackId) {
          setYoutubeId(fallbackId);
          setResolveNote("Metadata lookup failed; preview player and manual entry are active.");
          return;
        }
        setFormError(err.message);
      } else {
        setFormError("Could not reach the backend to resolve link.");
      }
    }
  };

  const handleUsePreviewTime = (target: "start" | "end") => {
    const player = playerRef.current;
    if (!player) return;
    const current = Math.max(0, Math.round(player.getCurrentTime()));
    hookEditedRef.current = true;
    if (target === "start") {
      setHookStartText(fmtTime(current));
    } else {
      setHookEndText(fmtTime(current));
    }
    const playerDuration = Math.round(player.getDuration() || 0);
    if (playerDuration > 0 && !durationSec) {
      setDurationSec(String(playerDuration));
    }
  };

  const toggleVibe = (name: string) => {
    setSelectedVibes((prev) =>
      prev.includes(name) ? prev.filter((item) => item !== name) : [...prev, name],
    );
  };

  const handleAddCustomVibe = async () => {
    const name = customVibeInput.trim();
    if (!name) return;
    try {
      const created = await createVibe.mutateAsync({ name });
      if (!selectedVibes.includes(created.name)) {
        setSelectedVibes((prev) => [...prev, created.name]);
      }
      setCustomVibeInput("");
    } catch {
      if (!selectedVibes.includes(name)) {
        setSelectedVibes((prev) => [...prev, name]);
      }
      setCustomVibeInput("");
    }
  };

  const buildPayload = (): SongCreatePayload | null => {
    const errors: Record<string, string> = {};
    if (!youtubeId || youtubeId.length !== 11) {
      errors.youtube_id = "Resolve a valid YouTube link first.";
    }
    if (!title.trim()) errors.title = "Title is required.";
    const artists = artistsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (artists.length === 0) errors.artists = "Enter at least one artist.";
    if (!language.trim()) errors.language = "Language is required.";
    const duration = Number(durationSec);
    if (!Number.isFinite(duration) || duration <= 0) {
      errors.duration_sec = "Enter song duration in seconds.";
    }
    const startSec = parseTime(hookStartText);
    const endSec = parseTime(hookEndText);
    if (startSec === null || startSec < 0) {
      errors.hook_start_sec = "Enter start as m:ss or seconds.";
    }
    if (endSec === null) {
      errors.hook_end_sec = "Enter end as m:ss or seconds.";
    } else if (startSec !== null && endSec < startSec + 5) {
      errors.hook_end_sec = "Must be at least 5 seconds after the start.";
    } else if (Number.isFinite(duration) && duration > 0 && endSec > duration) {
      errors.hook_end_sec = "Must not exceed song duration.";
    }
    if (selectedVibes.length === 0) {
      errors.vibes = "Select at least one vibe.";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return null;
    }

    return {
      youtube_id: youtubeId,
      title: title.trim(),
      artists,
      language: language.trim(),
      duration_sec: Math.round(duration),
      hook_start_sec: startSec!,
      hook_end_sec: endSec!,
      energy,
      vibes: selectedVibes,
      embeddable,
      needs_tuning: false,
    };
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFieldErrors({});
    setFormError("");
    setDuplicateId(null);

    const payload = buildPayload();
    if (!payload) return;

    try {
      if (isEditing && editingSong) {
        await updateSong.mutateAsync({
          id: editingSong.id,
          payload: { ...payload, is_blocked: isBlocked },
        });
      } else {
        await createSong.mutateAsync(payload);
      }
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "song_exists") {
          setDuplicateId(err.fields.existing_id ?? null);
          setFormError("This YouTube song is already in your library.");
          return;
        }
        setFieldErrors(err.fields);
        setFormError(err.message);
      } else {
        setFormError("Failed to save song.");
      }
    }
  };

  const handleUpdateExisting = async () => {
    if (!duplicateId) return;
    const payload = buildPayload();
    if (!payload) return;
    try {
      await updateSong.mutateAsync({ id: duplicateId, payload });
      onClose();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to update existing song.");
    }
  };

  const vibeNames = Array.from(new Set([...availableVibes.map((v) => v.name), ...selectedVibes]));

  return (
    <Modal open={open} title={isEditing ? "Edit song" : "Add song"} onClose={onClose}>
      <form className="hl-form" onSubmit={handleSubmit} noValidate>
        {!isEditing && (
          <div className="hl-field">
            <label htmlFor="add-youtube-url">YouTube link</label>
            <div className="hl-inline-row">
              <input
                id="add-youtube-url"
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://music.youtube.com/watch?v=..."
              />
              <button
                type="button"
                className="hl-secondary-btn"
                onClick={handleResolve}
                disabled={resolveMutation.isPending}
              >
                {resolveMutation.isPending ? "Resolving..." : "Resolve"}
              </button>
            </div>
            {fieldErrors.url && <p className="hl-error-text">{fieldErrors.url}</p>}
            {fieldErrors.youtube_id && <p className="hl-error-text">{fieldErrors.youtube_id}</p>}
            {resolveNote && <p className="hl-muted-text">{resolveNote}</p>}
          </div>
        )}

        <div className="hl-preview-row">
          <div className="hl-preview-frame" aria-label="Song audio preview">
            {!youtubeId ? (
              <span className="hl-muted-text">Audio preview appears here</span>
            ) : (
              <div className="hl-audio-faceplate">
                <p className="hl-audio-title">{title || "Audio preview"}</p>
                {artistsText && <p className="hl-audio-artist">{artistsText}</p>}
                <button
                  type="button"
                  className="hl-secondary-btn"
                  onClick={() => {
                    if (previewPlaying) {
                      playerRef.current?.pauseVideo();
                      setPreviewPlaying(false);
                    } else {
                      playerRef.current?.unMute?.();
                      playerRef.current?.playVideo();
                      setPreviewPlaying(true);
                    }
                  }}
                >
                  {previewPlaying ? "Pause audio" : "Play audio"}
                </button>
              </div>
            )}
            <div ref={previewHostRef} className="hl-deck--preload" aria-hidden="true" />
          </div>
          <div className="hl-preview-controls">
            <div className="hl-field">
              <label htmlFor="hook-start-input">Hook start (m:ss)</label>
              <div className="hl-inline-row">
                <input
                  id="hook-start-input"
                  type="text"
                  value={hookStartText}
                  onChange={(e) => {
                    hookEditedRef.current = true;
                    setHookStartText(e.target.value);
                  }}
                />
                <button
                  type="button"
                  className="hl-secondary-btn"
                  onClick={() => handleUsePreviewTime("start")}
                  disabled={!youtubeId}
                >
                  Use preview time for IN
                </button>
              </div>
              {fieldErrors.hook_start_sec && (
                <p className="hl-error-text">{fieldErrors.hook_start_sec}</p>
              )}
            </div>

            <div className="hl-field">
              <label htmlFor="hook-end-input">Hook end (m:ss)</label>
              <div className="hl-inline-row">
                <input
                  id="hook-end-input"
                  type="text"
                  value={hookEndText}
                  onChange={(e) => {
                    hookEditedRef.current = true;
                    setHookEndText(e.target.value);
                  }}
                />
                <button
                  type="button"
                  className="hl-secondary-btn"
                  onClick={() => handleUsePreviewTime("end")}
                  disabled={!youtubeId}
                >
                  Use preview time for OUT
                </button>
              </div>
              {fieldErrors.hook_end_sec && (
                <p className="hl-error-text">{fieldErrors.hook_end_sec}</p>
              )}
            </div>
          </div>
        </div>

        <div className="hl-form-grid">
          <div className="hl-field">
            <label htmlFor="song-title-input">Title</label>
            <input
              id="song-title-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            {fieldErrors.title && <p className="hl-error-text">{fieldErrors.title}</p>}
          </div>

          <div className="hl-field">
            <label htmlFor="song-artists-input">Artists (comma separated)</label>
            <input
              id="song-artists-input"
              type="text"
              value={artistsText}
              onChange={(e) => setArtistsText(e.target.value)}
            />
            {fieldErrors.artists && <p className="hl-error-text">{fieldErrors.artists}</p>}
          </div>

          <div className="hl-field">
            <label htmlFor="song-language-input">Language</label>
            <input
              id="song-language-input"
              type="text"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              placeholder="Hindi, Punjabi, English..."
            />
            {fieldErrors.language && <p className="hl-error-text">{fieldErrors.language}</p>}
          </div>

          <div className="hl-field">
            <label htmlFor="song-duration-input">Duration (seconds)</label>
            <input
              id="song-duration-input"
              type="number"
              min={1}
              value={durationSec}
              onChange={(e) => setDurationSec(e.target.value)}
            />
            {fieldErrors.duration_sec && (
              <p className="hl-error-text">{fieldErrors.duration_sec}</p>
            )}
          </div>
        </div>

        <div className="hl-field">
          <span>Energy</span>
          <div className="hl-chip-group">
            {([1, 2, 3] as const).map((lvl) => (
              <Chip
                key={lvl}
                label={lvl === 1 ? "1 · Warming up" : lvl === 2 ? "2 · Peak" : "3 · Banger"}
                selected={energy === lvl}
                onClick={() => setEnergy(lvl)}
              />
            ))}
          </div>
        </div>

        <div className="hl-field">
          <span>Vibes</span>
          <div className="hl-chip-group">
            {vibeNames.map((name) => (
              <Chip
                key={name}
                label={name}
                selected={selectedVibes.includes(name)}
                onClick={() => toggleVibe(name)}
              />
            ))}
          </div>
          <div className="hl-inline-row">
            <input
              type="text"
              aria-label="New custom vibe"
              value={customVibeInput}
              onChange={(e) => setCustomVibeInput(e.target.value)}
              placeholder="New custom vibe..."
            />
            <button type="button" className="hl-secondary-btn" onClick={handleAddCustomVibe}>
              Add vibe
            </button>
          </div>
          {fieldErrors.vibes && <p className="hl-error-text">{fieldErrors.vibes}</p>}
        </div>

        {isEditing && (
          <div className="hl-field">
            <span>Playback status</span>
            <label className="hl-checkbox">
              <input
                type="checkbox"
                checked={isBlocked}
                onChange={(e) => setIsBlocked(e.target.checked)}
              />
              Blocked (hide from user sets and Library)
            </label>
          </div>
        )}

        {formError && (
          <div className="hl-alert" role="alert">
            <p>{formError}</p>
            {duplicateId && (
              <button type="button" className="hl-secondary-btn" onClick={handleUpdateExisting}>
                Update existing song
              </button>
            )}
          </div>
        )}

        <div className="hl-modal-footer">
          <button type="button" className="hl-ghost-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="hl-primary-btn"
            disabled={createSong.isPending || updateSong.isPending}
          >
            {isEditing ? "Update song" : "Save song"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
