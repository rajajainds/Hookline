import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";

interface MarqueeTextProps {
  text: string;
  className?: string;
}

/**
 * Renders text statically when it fits, and smoothly glides left -> right -> left
 * when the text overflows its container width so buttons & layout never shift.
 */
export function MarqueeText({ text, className = "" }: MarqueeTextProps) {
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const trackRef = useRef<HTMLSpanElement | null>(null);
  const [shiftPx, setShiftPx] = useState(0);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const track = trackRef.current;
    if (!container || !track) return;

    const measure = () => {
      const overflow = Math.ceil(track.scrollWidth - container.clientWidth);
      setShiftPx(overflow > 4 ? overflow : 0);
    };

    measure();

    let cancelled = false;
    void document.fonts?.ready?.then(() => {
      if (!cancelled) measure();
    });

    if (typeof ResizeObserver === "undefined") {
      return () => {
        cancelled = true;
      };
    }
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(track);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [text]);

  const durationSec = shiftPx > 0 ? Math.max(5.5, Math.min(18, shiftPx / 32 + 3.5)) : 0;

  const style: CSSProperties | undefined =
    shiftPx > 0
      ? ({
          "--marquee-shift": `-${shiftPx}px`,
          "--marquee-dur": `${durationSec.toFixed(2)}s`,
        } as CSSProperties)
      : undefined;

  return (
    <span
      ref={containerRef}
      className={
        shiftPx > 0 ? `hl-marquee hl-marquee--active ${className}` : `hl-marquee ${className}`
      }
      title={text}
    >
      <span ref={trackRef} className="hl-marquee-track" style={style}>
        {text}
      </span>
    </span>
  );
}
