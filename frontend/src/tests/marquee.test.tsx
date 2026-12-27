import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MarqueeText } from "../components/MarqueeText";

describe("MarqueeText overflow carousel", () => {
  it("stays static when text fits within its container", () => {
    const { container } = render(<MarqueeText text="Barsaat" />);
    const outer = container.querySelector(".hl-marquee")!;
    expect(outer).not.toHaveClass("hl-marquee--active");
    expect(screen.getByText("Barsaat")).toBeInTheDocument();
  });

  it("activates bidirectional marquee CSS vars when text overflows container", () => {
    const protoClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const protoScrollWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");

    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get() {
        return 180;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
      configurable: true,
      get() {
        return 360;
      },
    });

    try {
      const { container } = render(
        <MarqueeText text="A Very Long Bollywood Title That Needs Smooth Marquee Scrolling" />,
      );
      const outer = container.querySelector(".hl-marquee")!;
      const track = container.querySelector(".hl-marquee-track") as HTMLElement;
      expect(outer).toHaveClass("hl-marquee--active");
      expect(track.style.getPropertyValue("--marquee-shift")).toBe("-180px");
      expect(track.style.getPropertyValue("--marquee-dur")).toMatch(/s$/);
    } finally {
      if (protoClientWidth)
        Object.defineProperty(HTMLElement.prototype, "clientWidth", protoClientWidth);
      if (protoScrollWidth)
        Object.defineProperty(HTMLElement.prototype, "scrollWidth", protoScrollWidth);
    }
  });
});
