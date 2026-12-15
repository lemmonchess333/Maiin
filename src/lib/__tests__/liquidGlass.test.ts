import { describe, it, expect, afterEach } from "vitest";
import {
  computeRefractionField,
  convexSquircleRefraction,
  roundedBoxSdf,
  supportsBackdropSvgFilter,
} from "../liquidGlass";

describe("liquidGlass — Snell's-law convex-squircle refraction optics", () => {
  const originalUa = navigator.userAgent;

  afterEach(() => {
    Object.defineProperty(navigator, "userAgent", {
      configurable: true,
      value: originalUa,
    });
  });

  it("computes exact signed distance inside, on, and outside a rounded pill", () => {
    expect(roundedBoxSdf(0, 0, 100, 30, 30)).toBe(-30);
    expect(roundedBoxSdf(0, 30, 100, 30, 30)).toBeCloseTo(0, 5);
    expect(roundedBoxSdf(100, 30, 100, 30, 30)).toBeGreaterThan(0);
  });

  it("monotonically bends rays inward along the convex squircle bezel and reaches zero at the flat core", () => {
    const edge = convexSquircleRefraction(0.05, 1.5, 18);
    const mid = convexSquircleRefraction(0.45, 1.5, 18);
    const nearFlat = convexSquircleRefraction(0.85, 1.5, 18);
    const flat = convexSquircleRefraction(1.0, 1.5, 18);

    expect(edge).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(nearFlat);
    expect(nearFlat).toBeGreaterThan(0);
    expect(flat).toBe(0);
    // Air-to-air (ior = 1) produces zero refraction
    expect(convexSquircleRefraction(0.1, 1.0, 18)).toBeCloseTo(0, 6);
  });

  it("generates a symmetric inward displacement field around the bezel with zero flat-core distortion", () => {
    const W = 120;
    const H = 48;
    const field = computeRefractionField({
      width: W,
      height: H,
      bezelPx: 12,
      ior: 1.5,
      thickness: 16,
      lensZoom: 0,
    });

    const at = (x: number, y: number) => y * W + x;
    // Flat interior center has zero distortion so labels stay crisp
    expect(field.dx[at(60, 24)]).toBe(0);
    expect(field.dy[at(60, 24)]).toBe(0);

    // Top bezel pushes downward (+y), bottom bezel pushes upward (-y)
    const topDy = field.dy[at(60, 2)];
    const botDy = field.dy[at(60, H - 3)];
    expect(topDy).toBeGreaterThan(0);
    expect(botDy).toBeLessThan(0);
    expect(topDy).toBeCloseTo(-botDy, 3);

    // Left bezel pushes rightward (+x), right bezel pushes leftward (-x)
    const leftDx = field.dx[at(2, 24)];
    const rightDx = field.dx[at(W - 3, 24)];
    expect(leftDx).toBeGreaterThan(0);
    expect(rightDx).toBeLessThan(0);
    expect(leftDx).toBeCloseTo(-rightDx, 3);
    expect(field.maxDisplacement).toBeGreaterThan(0);
  });

  it("adds gentle central magnification vectors when lensZoom > 0", () => {
    const field = computeRefractionField({
      width: 80,
      height: 48,
      bezelPx: 10,
      lensZoom: 0.08,
    });
    // Right of center inside the flat interior pulls inward (-x) to magnify
    const rightInterior = field.dx[24 * 80 + 55];
    const leftInterior = field.dx[24 * 80 + 25];
    expect(rightInterior).toBeLessThan(0);
    expect(leftInterior).toBeGreaterThan(0);
  });

  it("gates SVG backdrop-filter strictly to Chromium and excludes WebKit/Safari/iOS", () => {
    const origCss = globalThis.CSS;
    const origWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {},
    });
    Object.defineProperty(globalThis, "CSS", {
      configurable: true,
      value: { supports: () => true },
    });

    try {
      // iPhone Safari
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
      });
      expect(supportsBackdropSvgFilter()).toBe(false);

      // Chrome on iOS (WebKit under the hood -> CriOS, must NOT enable)
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1",
      });
      expect(supportsBackdropSvgFilter()).toBe(false);

      // Firefox
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:136.0) Gecko/20100101 Firefox/136.0",
      });
      expect(supportsBackdropSvgFilter()).toBe(false);

      // Desktop Chromium
      Object.defineProperty(navigator, "userAgent", {
        configurable: true,
        value:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
      });
      expect(supportsBackdropSvgFilter()).toBe(true);
    } finally {
      Object.defineProperty(globalThis, "CSS", {
        configurable: true,
        value: origCss,
      });
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: origWindow,
      });
    }
  });
});
