import { memo } from "react";

import type { Song } from "../api/types";
import { fmtTime } from "../engine/timeline";
import { EnergyBars } from "./EnergyBars";
import { MarqueeText } from "./MarqueeText";

interface SongRowProps {
  song: Song;
  onEdit?: (song: Song) => void;
  onEditHook?: (song: Song) => void;
  onDelete?: (song: Song) => void;
  onToggleBlocked?: (song: Song) => void;
  onToggleSelect?: (song: Song) => void;
  selected?: boolean;
  readOnly?: boolean;
}

export const SongRow = memo(function SongRow({
  song,
  onEdit,
  onEditHook,
  onDelete,
  onToggleBlocked,
  onToggleSelect,
  selected = false,
  readOnly = false,
}: SongRowProps) {
  return (
    <article className="hl-song-row">
      <div className="hl-song-main">
        <div className="hl-song-title-line">
          <h2 className="hl-song-title">
            <MarqueeText text={song.title} />
          </h2>
          <EnergyBars energy={song.energy} />
          {song.is_blocked && <span className="hl-badge hl-badge--sun">Blocked</span>}
          {!song.embeddable && <span className="hl-badge hl-badge--flare">Non-embeddable</span>}
          {song.needs_tuning && <span className="hl-badge hl-badge--sun">Needs tuning</span>}
        </div>
        <p className="hl-song-meta">
          {song.artists.join(", ")} · {song.language} · {song.vibes.join(", ")} · Hook{" "}
          <span className="hl-mono">
            {fmtTime(song.hook_start_sec)} → {fmtTime(song.hook_end_sec)}
          </span>{" "}
          / <span className="hl-mono">{fmtTime(song.duration_sec)}</span>
        </p>
      </div>
      {(!readOnly || onToggleSelect) && (
        <div className="hl-song-actions">
          {onToggleSelect && (
            <button
              type="button"
              className={selected ? "hl-primary-btn" : "hl-secondary-btn"}
              onClick={() => onToggleSelect(song)}
            >
              {selected ? "Added ✓" : "+ Add"}
            </button>
          )}
          {!readOnly && onToggleBlocked && (
            <button
              type="button"
              className="hl-secondary-btn"
              onClick={() => onToggleBlocked(song)}
            >
              {song.is_blocked ? "Unblock" : "Block"}
            </button>
          )}
          {onEditHook && (
            <button type="button" className="hl-secondary-btn" onClick={() => onEditHook(song)}>
              Edit hook
            </button>
          )}
          {onEdit && (
            <button type="button" className="hl-secondary-btn" onClick={() => onEdit(song)}>
              Edit
            </button>
          )}
          {onDelete && (
            <button type="button" className="hl-ghost-btn" onClick={() => onDelete(song)}>
              Delete
            </button>
          )}
        </div>
      )}
    </article>
  );
});
