import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import MedalArt from "../MedalArt";

const labels: string[] = [];
const draw = vi.fn();
const stop = vi.fn();
const animate = vi.fn(() => ({ cancel: stop }));
const props = {
  tier: "silver",
  figure: "25",
  unit: "km",
  sport: "running",
  edition: "Dec 2026",
} as const;

// jsdom has no Canvas 2D implementation. Exercise the actual generator
// and capture the text it stamps, leaving pixel comparison to the browser.
class CanvasStub {
  roundRect() {}
  createConicGradient() {
    return { addColorStop() {} };
  }
  createLinearGradient = this.createConicGradient;
  createRadialGradient = this.createConicGradient;
  drawImage = draw;
  measureText() {
    return {
      actualBoundingBoxLeft: 1,
      actualBoundingBoxRight: 50,
      actualBoundingBoxAscent: 30,
    };
  }
  fillText(text: string) {
    labels.push(text);
  }
}

beforeEach(() => {
  vi.stubGlobal("Path2D", class {});
  vi.stubGlobal("CanvasRenderingContext2D", CanvasStub);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () =>
      new Proxy(new CanvasStub(), {
        get(target, key) {
          return Reflect.get(target, key) ?? (() => {});
        },
      }) as unknown as CanvasRenderingContext2D
  );
  Object.defineProperty(HTMLElement.prototype, "animate", {
    configurable: true,
    value: animate,
  });
});

afterEach(() => {
  cleanup();
  labels.length = 0;
  Reflect.deleteProperty(HTMLElement.prototype, "animate");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("Mileage artwork", () => {
  it("engraves the current threshold, unit and edition on the full face", async () => {
    const { container, getByRole } = render(
      <MedalArt
        {...props}
        size={180}
        figure="15.5"
        unit="mi"
        label="Silver, 15.5 miles, December 2026"
      />
    );
    const artwork = getByRole("img", {
      name: "Silver, 15.5 miles, December 2026",
    });
    await waitFor(() =>
      expect(artwork).toHaveAttribute("data-medal-art", "minted")
    );
    expect(artwork).toHaveAttribute("data-medal-variant", "full");
    expect(container.querySelectorAll("canvas")).toHaveLength(2);
    expect(labels.join("")).toContain("DEC 2026");
    expect(labels).toContain("15.5");
    expect(labels).toContain("MI");
    expect(animate).not.toHaveBeenCalled();
  });
  it("uses the same compact face on profile coins, without the ribbon or date", async () => {
    const { container, rerender } = render(<MedalArt {...props} size={70} />);
    await waitFor(() =>
      expect(container.firstChild).toHaveAttribute("data-medal-art", "minted")
    );
    expect(labels).toEqual(["25", "25", "KM", "KM"]);
    expect(container.firstChild).toHaveStyle({ aspectRatio: "4 / 5" });
    rerender(<MedalArt {...props} size={70} variant="coin" />);
    await waitFor(() => expect(draw).toHaveBeenCalledTimes(3));
    expect(container.firstChild).toHaveStyle({ aspectRatio: "1" });
    expect(container.querySelectorAll("canvas")).toHaveLength(1);
    expect(labels).toHaveLength(4);
  });
  it("turns just the face once on a live upgrade, never on mount or in reduced motion", async () => {
    const { container, rerender } = render(
      <MedalArt {...props} tier="bronze" figure="10" turn />
    );
    await waitFor(() =>
      expect(container.firstChild).toHaveAttribute("data-medal-art", "minted")
    );
    expect(animate).not.toHaveBeenCalled();
    rerender(<MedalArt {...props} turn />);
    await waitFor(() => expect(animate).toHaveBeenCalledTimes(3));
    expect(animate.mock.contexts).not.toContain(
      container.querySelector("canvas")
    );
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    rerender(<MedalArt {...props} tier="gold" figure="50" turn />);
    await waitFor(() => expect(labels).toContain("50"));
    expect(animate).toHaveBeenCalledTimes(3);
    expect(stop).toHaveBeenCalledTimes(3);
  });
  it("retains illustrations for time trials even with canvas available", () => {
    const { container } = render(
      <MedalArt
        {...props}
        unit="5K"
        figure="24:00"
        imageSrc="/medals/race.webp"
      />
    );
    expect(container.firstChild).toHaveAttribute("data-medal-art", "image");
    expect(container.querySelector("canvas")).toBeNull();
  });
});
