import { describe, expect, it, vi } from "vitest";
import {
  drawMedalBackCanvas,
  drawMedalFrontCanvas,
  drawMedalRoughnessCanvas,
  formatEarnedDate,
  wrapTextLines,
  type MedalFaceSpec,
} from "../medalTextures";

function makeMockCanvas(size = 512) {
  const fillTexts: string[] = [];
  const strokeTexts: string[] = [];
  const drawImages: unknown[] = [];

  const ctx = {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    clip: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    setLineDash: vi.fn(),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    drawImage: vi.fn((...args: unknown[]) => drawImages.push(args)),
    fillText: vi.fn((text: string) => fillTexts.push(text)),
    strokeText: vi.fn((text: string) => strokeTexts.push(text)),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    globalAlpha: 1,
    font: "",
    textAlign: "left" as CanvasTextAlign,
    textBaseline: "alphabetic" as CanvasTextBaseline,
  };

  const canvas = {
    width: size,
    height: size,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement;

  return { canvas, ctx, fillTexts, strokeTexts, drawImages };
}

describe("medalTextures — procedural 3D medal artwork & engraving", () => {
  it("formats earned ISO timestamps in en-GB order and ignores invalid dates", () => {
    // The day the person earned it on their own clock: 14:30 UTC on 7
    // December is already the 8th in Auckland, so the instant is built from
    // a local time, not pinned in UTC (the nightly time-zone runs).
    expect(formatEarnedDate(new Date(2026, 11, 7, 14, 30).toISOString())).toBe(
      "Earned 7 Dec 2026"
    );
    expect(formatEarnedDate(null)).toBeNull();
    expect(formatEarnedDate(undefined)).toBeNull();
    expect(formatEarnedDate("not-a-date")).toBeNull();
  });

  it("wraps engraved titles cleanly within maxCharsPerLine and maxLines", () => {
    expect(wrapTextLines("First log", 18, 2)).toEqual(["First log"]);
    expect(wrapTextLines("November Mileage Challenge", 18, 2)).toEqual([
      "November Mileage",
      "Challenge",
    ]);
    expect(
      wrapTextLines("Super Ultra Marathon Endurance Finisher Medal", 14, 2)
    ).toEqual(["Super Ultra", "Marathon…"]);
    expect(wrapTextLines("   ", 14, 2)).toEqual([]);
  });

  it("draws procedural front canvas for hex badges and upgrades cleanly with bespoke art", () => {
    const spec: MedalFaceSpec = {
      shape: "hex",
      tier: "gold",
      title: "30 days in a row",
      subtitle: "30-day streak",
      earnedLabel: "Earned 7 Dec 2026",
    };

    const drawn = makeMockCanvas(512);
    drawMedalFrontCanvas(drawn.canvas, spec);
    expect(drawn.fillTexts).toContain("30 days in a");
    expect(drawn.fillTexts).toContain("row");
    expect(drawn.drawImages).toHaveLength(0);

    const art = makeMockCanvas(512);
    const fakeImg = {
      naturalWidth: 512,
      naturalHeight: 512,
    } as HTMLImageElement;
    drawMedalFrontCanvas(art.canvas, spec, fakeImg);
    expect(art.drawImages).toHaveLength(1);
  });

  it("draws round challenge medal figure, unit, and uppercase edition banner", () => {
    const spec: MedalFaceSpec = {
      shape: "round",
      tier: "gold",
      title: "November Mileage",
      subtitle: "52.4 km",
      earnedLabel: "1–30 November 2026",
      figure: "50",
      unit: "km",
      edition: "Nov 2026",
    };

    const drawn = makeMockCanvas(512);
    drawMedalFrontCanvas(drawn.canvas, spec);
    expect(drawn.fillTexts).toContain("50");
    expect(drawn.fillTexts).toContain("km");
    expect(drawn.fillTexts).toContain("NOV 2026");

    const withArt = makeMockCanvas(512);
    drawMedalFrontCanvas(withArt.canvas, spec, {
      naturalWidth: 400,
      naturalHeight: 400,
    } as HTMLImageElement);
    expect(withArt.drawImages).toHaveLength(1);
    expect(withArt.fillTexts).toContain("50 km");
    expect(withArt.fillTexts).toContain("NOV 2026");
  });

  it("engraves the back face with tier hallmark, title, stat, earned date, and TROPOS mark", () => {
    const spec: MedalFaceSpec = {
      shape: "round",
      tier: "platinum",
      title: "Ultimate Athlete",
      subtitle: "100 workouts & 100 km",
      earnedLabel: "Earned 7 Dec 2026",
    };

    const { canvas, fillTexts } = makeMockCanvas(512);
    drawMedalBackCanvas(canvas, spec);
    expect(fillTexts).toContain("PLATINUM");
    expect(fillTexts).toContain("Ultimate Athlete");
    expect(fillTexts).toContain("100 workouts & 100 km");
    expect(fillTexts).toContain("EARNED 7 DEC 2026");
    expect(fillTexts).toContain("TROPOS");
  });

  it("draws brushed-metal roughness map and tolerates null 2D contexts", () => {
    const { canvas, ctx } = makeMockCanvas(256);
    drawMedalRoughnessCanvas(canvas, "hex");
    expect(ctx.fillRect).toHaveBeenCalled();
    expect(ctx.stroke).toHaveBeenCalled();

    const nullCanvas = {
      width: 256,
      height: 256,
      getContext: () => null,
    } as unknown as HTMLCanvasElement;
    expect(() =>
      drawMedalFrontCanvas(nullCanvas, {
        shape: "hex",
        tier: "bronze",
        title: "Test",
      })
    ).not.toThrow();
    expect(() =>
      drawMedalBackCanvas(nullCanvas, {
        shape: "round",
        tier: "silver",
        title: "Test",
      })
    ).not.toThrow();
    expect(() => drawMedalRoughnessCanvas(nullCanvas, "round")).not.toThrow();
  });
});
