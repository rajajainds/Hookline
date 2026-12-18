import { IconCheck } from "./Icons";

interface TileProps {
  title: string;
  subtitle: string;
  selected: boolean;
  isNew?: boolean;
  newLabel?: string;
  onClick: () => void;
}

export function Tile({
  title,
  subtitle,
  selected,
  isNew = false,
  newLabel = "JUST DROPPED",
  onClick,
}: TileProps) {
  return (
    <button
      type="button"
      className={selected ? "hl-tile hl-tile--selected" : "hl-tile"}
      aria-pressed={selected}
      onClick={onClick}
    >
      {isNew && <span className="hl-pill-new hl-pill-new--tilted">• {newLabel}</span>}
      <div className="hl-tile-top">
        <span className="hl-tile-title">{title}</span>
        {selected && (
          <span className="hl-tile-check" aria-hidden="true">
            <IconCheck size={14} />
          </span>
        )}
      </div>
      <span className="hl-tile-subtitle">{subtitle}</span>
    </button>
  );
}
