import { memo, useEffect, useMemo, useRef, useState } from "react";

import { fmtTime, heartbeatBars, seededBars } from "../engine/timeline";

interface TimelineProps {
  youtubeId: string;
  durationSec: number;
  positionSec: number;
  hookStartSec: number;
  hookEndSec: number;
  variant?: "editor" | "hero";
  hideHeaderClock?: boolean;
  decorative?: boolean;
  playFull?: boolean;
  onChangeHook?: (startSec: number, endSec: number, kind: "drag" | "click") => void;
  onSeek?: (seconds: number) => void;
}

type DragTarget = "window" | "in" | "out" | "seek" | null;

export const Timeline = memo(function Timeline({
  youtubeId,
  durationSec,
  positionSec,
  hookStartSec,
  hookEndSec,
  variant = "editor",
  hideHeaderClock = false,
  decorative = false,
  playFull = false,
  onChangeHook,
  onSeek,
}: TimelineProps) {
  const isHero = variant === "hero";
  const safeDuration = Math.max(5, durationSec);
  const bars = useMemo(
    () =>
      isHero
        ? heartbeatBars(youtubeId, hookStartSec, hookEndSec, safeDuration, 88)
        : seededBars(youtubeId, 60),
    [isHero, youtubeId, hookStartSec, hookEndSec, safeDuration],
  );
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragTarget, setDragTarget] = useState<DragTarget>(null);
  const [previewBounds, setPreviewBounds] = useState<{ start: number; end: number } | null>(null);
  const [previewSeekSec, setPreviewSeekSec] = useState<number | null>(null);
  const [hoverSec, setHoverSec] = useState<number | null>(null);
  const [hoverHook, setHoverHook] = useState(false);
  const didDragRef = useRef(false);

  const canEditHook = Boolean(onChangeHook);
  const canSeek = Boolean(onSeek) && !canEditHook;

  const activeStart = previewBounds ? previewBounds.start : hookStartSec;
  const activeEnd = previewBounds ? previewBounds.end : hookEndSec;
  const effectivePosition = previewSeekSec !== null ? previewSeekSec : positionSec;

  const displayPosition =
    previewSeekSec !== null ? previewSeekSec : Math.floor(Math.max(0, positionSec));

  const inPct = Math.max(0, Math.min(100, (activeStart / safeDuration) * 100));
  const outPct = Math.max(inPct, Math.min(100, (activeEnd / safeDuration) * 100));
  const playheadPct = Math.max(0, Math.min(100, (effectivePosition / safeDuration) * 100));
  const hoverPct =
    hoverSec !== null ? Math.max(0, Math.min(100, (hoverSec / safeDuration) * 100)) : null;
  const isHoverInsideHook =
    hoverHook || (hoverSec !== null && hoverSec >= activeStart && hoverSec <= activeEnd);
  const rulerTicks = useMemo(
    () => [0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.round(ratio * safeDuration)),
    [safeDuration],
  );

  // Prevent IN/OUT text badges colliding or clipping past mobile viewport edges
  const labelInPct = isHero ? Math.max(7, Math.min(82, inPct)) : inPct;
  const labelOutPct = isHero ? Math.max(labelInPct + 12, Math.min(93, outPct)) : outPct;

  const clientXToSeconds = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || !Number.isFinite(clientX)) return hookStartSec;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * safeDuration);
  };

  const computeMovedWindow = (targetSec: number): { start: number; end: number } => {
    const hookLen = Math.max(5, hookEndSec - hookStartSec);
    const maxStart = Math.max(0, safeDuration - hookLen);
    const start = Math.max(0, Math.min(maxStart, targetSec));
    const end = Math.min(safeDuration, start + hookLen);
    return { start, end };
  };

  useEffect(() => {
    if (!dragTarget) return;

    const onPointerMove = (event: PointerEvent) => {
      didDragRef.current = true;
      const sec = clientXToSeconds(event.clientX);
      if (dragTarget === "seek" && onSeek) {
        setPreviewSeekSec(sec);
      } else if (dragTarget === "window" && onChangeHook) {
        setPreviewBounds(computeMovedWindow(sec));
      } else if (dragTarget === "in" && onChangeHook) {
        const clampedStart = Math.max(0, Math.min(hookEndSec - 5, sec));
        setPreviewBounds({ start: clampedStart, end: hookEndSec });
      } else if (dragTarget === "out" && onChangeHook) {
        const clampedEnd = Math.min(safeDuration, Math.max(hookStartSec + 5, sec));
        setPreviewBounds({ start: hookStartSec, end: clampedEnd });
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      const sec = clientXToSeconds(event.clientX);
      if (dragTarget === "seek" && onSeek) {
        setDragTarget(null);
        setPreviewSeekSec(null);
        if (didDragRef.current) {
          onSeek(sec);
        }
        return;
      }

      if (onChangeHook) {
        let nextStart = hookStartSec;
        let nextEnd = hookEndSec;
        if (dragTarget === "window") {
          const moved = computeMovedWindow(sec);
          nextStart = moved.start;
          nextEnd = moved.end;
        } else if (dragTarget === "in") {
          nextStart = Math.max(0, Math.min(hookEndSec - 5, sec));
        } else if (dragTarget === "out") {
          nextEnd = Math.min(safeDuration, Math.max(hookStartSec + 5, sec));
        }
        setDragTarget(null);
        setPreviewBounds(null);
        onChangeHook(nextStart, nextEnd, didDragRef.current ? "drag" : "click");
        return;
      }

      setDragTarget(null);
      setPreviewBounds(null);
      setPreviewSeekSec(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
    };
  });

  const handleTrackClick = (event: React.MouseEvent) => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    const sec = clientXToSeconds(event.clientX);
    if (canEditHook && onChangeHook) {
      const hookLen = Math.max(5, hookEndSec - hookStartSec);
      const maxStart = Math.max(0, safeDuration - hookLen);
      const nextStart = Math.max(0, Math.min(maxStart, sec));
      const nextEnd = Math.min(safeDuration, nextStart + hookLen);
      onChangeHook(nextStart, nextEnd, "click");
    } else if (canSeek && onSeek) {
      onSeek(sec);
    }
  };

  return (
    <div className={isHero ? "hl-timeline-wrap hl-timeline-wrap--hero" : "hl-timeline-wrap"}>
      {!hideHeaderClock && (
        <div className="hl-timeline-labels">
          <span className="hl-mono">
            IN {fmtTime(activeStart)} · OUT {fmtTime(activeEnd)}
          </span>
          <span className="hl-mono" data-testid="timeline-clock">
            {fmtTime(displayPosition)} / {fmtTime(durationSec)}
          </span>
        </div>
      )}
      <div className="hl-timeline-stage">
        {isHero && (
          <>
            <span
              className="hl-hb-label hl-hb-label--in hl-mono"
              style={{ left: `${labelInPct}%` }}
            >
              IN {fmtTime(activeStart)}
            </span>
            <span
              className="hl-hb-label hl-hb-label--out hl-mono"
              style={{ left: `${labelOutPct}%` }}
            >
              OUT {fmtTime(activeEnd)}
            </span>
          </>
        )}
        <div
          ref={trackRef}
          className={isHero ? "hl-timeline-track hl-timeline-track--hero" : "hl-timeline-track"}
          role={decorative ? undefined : "slider"}
          aria-hidden={decorative || undefined}
          aria-label={
            decorative ? undefined : canEditHook ? "Track hook timeline" : "Seek playback timeline"
          }
          aria-valuemin={decorative ? undefined : 0}
          aria-valuemax={decorative ? undefined : safeDuration}
          aria-valuenow={decorative ? undefined : Math.round(effectivePosition)}
          tabIndex={decorative ? undefined : 0}
          onKeyDown={
            decorative
              ? undefined
              : (e) => {
                  if (!canSeek || !onSeek) return;
                  if (e.key === "ArrowRight") {
                    e.preventDefault();
                    onSeek(Math.min(safeDuration, effectivePosition + 5));
                  } else if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    onSeek(Math.max(0, effectivePosition - 5));
                  }
                }
          }
          onPointerDown={
            decorative
              ? undefined
              : () => {
                  if (canSeek) {
                    didDragRef.current = false;
                    setDragTarget("seek");
                  } else if (canEditHook) {
                    didDragRef.current = false;
                    setDragTarget("window");
                  }
                }
          }
          onPointerMove={
            decorative
              ? undefined
              : (e) => {
                  if (Number.isFinite(e.clientX)) {
                    setHoverSec(clientXToSeconds(e.clientX));
                  }
                }
          }
          onMouseMove={
            decorative
              ? undefined
              : (e) => {
                  setHoverSec(clientXToSeconds(e.clientX));
                }
          }
          onPointerLeave={
            decorative
              ? undefined
              : () => {
                  setHoverSec(null);
                  setHoverHook(false);
                }
          }
          onMouseLeave={
            decorative
              ? undefined
              : () => {
                  setHoverSec(null);
                  setHoverHook(false);
                }
          }
          onClick={decorative ? undefined : handleTrackClick}
        >
          <div
            className={
              isHero
                ? "hl-timeline-hook hl-timeline-hook--hero"
                : isHoverInsideHook
                  ? "hl-timeline-hook hl-timeline-hook--hovered"
                  : "hl-timeline-hook"
            }
            style={{ left: `${inPct}%`, width: `${Math.max(0.5, outPct - inPct)}%` }}
            onPointerEnter={() => setHoverHook(true)}
            onPointerLeave={() => setHoverHook(false)}
          />
          {!isHero && (
            <div
              className="hl-timeline-elapsed"
              style={{ width: `${playheadPct}%` }}
              aria-hidden="true"
            />
          )}
          <div
            className={isHero ? "hl-timeline-bars hl-timeline-bars--mirrored" : "hl-timeline-bars"}
            aria-hidden="true"
          >
            {bars.map((height, idx) => {
              const barPct = ((idx + 0.5) / bars.length) * 100;
              const inHook = barPct >= inPct && barPct <= outPct;
              const isPast = barPct <= playheadPct;
              let barClass = "hl-tbar";
              if (isHero) {
                if (inHook && isPast) {
                  barClass = "hl-tbar hl-tbar--hook-played";
                } else if (inHook) {
                  barClass = "hl-tbar hl-tbar--hook-ink";
                } else if (playFull) {
                  barClass = isPast ? "hl-tbar hl-tbar--full-past" : "hl-tbar hl-tbar--full-ink";
                } else if (isPast) {
                  barClass = "hl-tbar hl-tbar--past-dim";
                }
              } else {
                barClass = inHook
                  ? "hl-tbar hl-tbar--hook"
                  : isPast
                    ? "hl-tbar hl-tbar--past"
                    : "hl-tbar";
              }
              return (
                <span
                  key={idx}
                  className={barClass}
                  style={{ height: `${Math.round(height * 100)}%` }}
                />
              );
            })}
          </div>
          {hoverPct !== null && hoverSec !== null && (
            <div
              className="hl-timeline-hover-line"
              style={{ left: `${hoverPct}%` }}
              aria-hidden="true"
            />
          )}
          <div className="hl-timeline-playhead" style={{ left: `${playheadPct}%` }} />
        </div>
        {!isHero && (
          <div
            className="hl-timeline-playhead-tick hl-mono"
            style={{ left: `${playheadPct}%` }}
            aria-hidden="true"
          >
            {fmtTime(displayPosition)}
          </div>
        )}
        {hoverPct !== null && hoverSec !== null && (
          <div
            className="hl-timeline-hover-tip hl-mono"
            style={{ left: `${hoverPct}%` }}
            role="status"
          >
            {isHoverInsideHook
              ? `Hook ${fmtTime(activeStart)}–${fmtTime(activeEnd)} · ${fmtTime(hoverSec)}`
              : fmtTime(hoverSec)}
          </div>
        )}
        {canEditHook ? (
          <>
            <button
              type="button"
              className="hl-timeline-handle hl-timeline-handle--in"
              style={{ left: `${inPct}%` }}
              aria-label="Drag hook IN handle"
              onPointerEnter={() => {
                setHoverHook(true);
                setHoverSec(activeStart);
              }}
              onPointerLeave={() => setHoverHook(false)}
              onPointerDown={(e) => {
                e.stopPropagation();
                didDragRef.current = false;
                setDragTarget("in");
              }}
            >
              IN
            </button>
            <button
              type="button"
              className="hl-timeline-handle hl-timeline-handle--out"
              style={{ left: `${outPct}%` }}
              aria-label="Drag hook OUT handle"
              onPointerEnter={() => {
                setHoverHook(true);
                setHoverSec(activeEnd);
              }}
              onPointerLeave={() => setHoverHook(false)}
              onPointerDown={(e) => {
                e.stopPropagation();
                didDragRef.current = false;
                setDragTarget("out");
              }}
            >
              OUT
            </button>
          </>
        ) : !isHero ? (
          <>
            <span
              className={
                isHoverInsideHook
                  ? "hl-timeline-marker hl-timeline-marker--in hl-timeline-marker--locked hl-timeline-marker--active"
                  : "hl-timeline-marker hl-timeline-marker--in hl-timeline-marker--locked"
              }
              style={{ left: `${inPct}%` }}
            >
              IN
            </span>
            <span
              className={
                isHoverInsideHook
                  ? "hl-timeline-marker hl-timeline-marker--out hl-timeline-marker--locked hl-timeline-marker--active"
                  : "hl-timeline-marker hl-timeline-marker--out hl-timeline-marker--locked"
              }
              style={{ left: `${outPct}%` }}
            >
              OUT
            </span>
          </>
        ) : null}
      </div>
      {!isHero && (
        <div className="hl-timeline-ruler hl-mono" aria-hidden="true">
          {rulerTicks.map((tickSec, idx) => (
            <span key={idx}>{fmtTime(tickSec)}</span>
          ))}
        </div>
      )}
      {!isHero && canSeek && Math.abs(effectivePosition - activeStart) < 5 && (
        <p className="hl-timeline-hint">Click or drag anywhere on the bar to jump</p>
      )}
    </div>
  );
});
