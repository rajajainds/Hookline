interface LoadingDotsProps {
  label?: string;
  compact?: boolean;
}

export function LoadingDots({ label = "Loading...", compact = false }: LoadingDotsProps) {
  return (
    <div
      className={compact ? "hl-loading-dots hl-loading-dots--compact" : "hl-loading-dots"}
      role="status"
      aria-live="polite"
    >
      <span className="hl-loading-dots-group" aria-hidden="true">
        <span className="hl-ldot hl-ldot--1" />
        <span className="hl-ldot hl-ldot--2" />
        <span className="hl-ldot hl-ldot--3" />
      </span>
      <span className="hl-loading-dots-label">{label}</span>
    </div>
  );
}
