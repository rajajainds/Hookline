interface EnergyBarsProps {
  energy: 1 | 2 | 3;
}

export function EnergyBars({ energy }: EnergyBarsProps) {
  return (
    <span
      role="img"
      className="hl-energy"
      aria-label={`Energy ${energy} of 3`}
      title={`Energy ${energy}/3`}
    >
      {[1, 2, 3].map((level) => (
        <span
          key={level}
          className={
            level <= energy
              ? `hl-energy-bar hl-energy-bar--${level} hl-energy-bar--on`
              : `hl-energy-bar hl-energy-bar--${level}`
          }
        />
      ))}
    </span>
  );
}
