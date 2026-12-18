import { IconCheck } from "./Icons";

interface ChipProps {
  label: string;
  selected?: boolean;
  count?: number;
  onClick?: () => void;
}

export function Chip({ label, selected = false, count, onClick }: ChipProps) {
  return (
    <button
      type="button"
      className={selected ? "hl-chip hl-chip--selected" : "hl-chip"}
      aria-pressed={selected}
      onClick={onClick}
    >
      {selected && (
        <span className="hl-chip-check" aria-hidden="true">
          <IconCheck size={12} />
        </span>
      )}
      <span>{label}</span>
      {count !== undefined && <span className="hl-chip-count">{count}</span>}
    </button>
  );
}
