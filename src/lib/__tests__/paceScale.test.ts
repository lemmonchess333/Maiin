/**
 * The run's scales read in any colour vision (DS10 call 2). A finished
 * run's route is a light-to-dark scale within the running coral
 * (`THEME.routePace`, owner 29 November 2026), deep where faster and light
 * where slower: each neighbouring step is 15 or more apart (CIEDE2000) in
 * normal vision and at deuteranopia and protanopia severity 100. The live
 * run's pace bar needs no scale: it says fast or slow in words. The
 * heart-rate zones keep their scale with zone 5 off the running coral and
 * the error red.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { THEME } from "@/lib/theme";
import { ROUTE_PACE_STEPS } from "@/components/run/routePace";
import { distance, contrast, type Vision } from "@/test/colourVision";

const VISIONS: Vision[] = ["normal", "deutan", "protan"];
const ROUTE = [
  THEME.routePace.fast,
  THEME.routePace.average,
  THEME.routePace.slow,
];

/** A colour's hue angle, in degrees (HSL). */
function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  const h =
    max === r
      ? ((g - b) / d) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
/** `a` laid over `b` at `alpha`, as a hex. */
function mix(a: string, b: string, alpha: number): string {
  const ch = (h: string, i: number) =>
    parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return (
    "#" +
    [0, 1, 2]
      .map((i) =>
        Math.round(ch(a, i) * alpha + ch(b, i) * (1 - alpha))
          .toString(16)
          .padStart(2, "0")
      )
      .join("")
  );
}

function neighbours(steps: string[]) {
  return steps.slice(1).map((b, i) => [steps[i], b] as const);
}

describe("the live run's pace bar", () => {
  it("says fast and slow in words, and colours neither", () => {
    const bar = readFileSync(
      resolve(process.cwd(), "src/components/run/PaceZoneBar.tsx"),
      "utf8"
    );
    expect(bar).toContain('diff > 0 ? "slow" : "fast"');
    // The one colour is the target's range, while the runner is inside it.
    expect(bar.match(/bg-running/g)).toHaveLength(1);
    expect(bar).toContain('onPace ? "bg-running"');
    expect(bar).not.toMatch(/THEME\.|bg-(success|warning|destructive)/);
  });
});

describe("a finished run's route, shaded within coral", () => {
  it("is the colours the route is drawn in", () => {
    expect(ROUTE_PACE_STEPS.map((step) => step.color)).toEqual(ROUTE);
  });

  it.each(VISIONS)("neighbouring steps are 15 or more apart (%s)", (v) => {
    for (const [a, b] of neighbours(ROUTE))
      expect(distance(a, b, v), `${a} / ${b}`).toBeGreaterThanOrEqual(15);
  });

  it("runs deep to light from fast to slow, through the running coral", () => {
    expect(THEME.routePace.average).toBe(THEME.running);
    const lum = ROUTE.map((c) => contrast(c, "#000000"));
    expect(lum[0]).toBeLessThan(lum[1]);
    expect(lum[1]).toBeLessThan(lum[2]);
  });

  it("is one hue: every step within 10° of the coral's (rule 13 allows 30°)", () => {
    for (const c of ROUTE)
      expect(Math.abs(hue(c) - hue(THEME.running)), c).toBeLessThanOrEqual(10);
  });

  it("the coral and the light step read on the dark map's ground at 4.5:1, the deep step at 2.5:1", () => {
    // The deep step is the trade for the 15 apart above: 2.67:1 on the
    // dark map, where it always sits between coral stretches.
    expect(contrast(THEME.routePace.average, "#1B1B1F")).toBeGreaterThan(4.5);
    expect(contrast(THEME.routePace.slow, "#1B1B1F")).toBeGreaterThan(4.5);
    expect(contrast(THEME.routePace.fast, "#1B1B1F")).toBeGreaterThan(2.5);
    // On the light map the deep step and the coral read; the light step
    // has the route's dark casing round it.
    expect(contrast(THEME.routePace.fast, "#ECECEF")).toBeGreaterThan(4.5);
    expect(contrast(THEME.routePace.average, "#ECECEF")).toBeGreaterThan(3);
  });

  it.each([
    ["light", "#FFFFFF", "#09090B"],
    ["dark", "#25252A", "#F4F4F6"],
  ])(
    "every step of the key reads on the %s card at 3:1, by its fill or its edge",
    (_theme, card, text) => {
      // The swatch's edge is the text colour at 50% (`ring-foreground/50`).
      const edge = mix(text, card, 0.5);
      for (const step of ROUTE)
        expect(
          Math.max(contrast(step, card), contrast(edge, card)),
          step
        ).toBeGreaterThanOrEqual(3);
      const legend = readFileSync(
        resolve(process.cwd(), "src/components/run/PaceLegend.tsx"),
        "utf8"
      );
      expect(legend).toContain("ring-1 ring-foreground/50");
    }
  );
});

describe("the heart-rate zones", () => {
  /* The zones keep their scale (teal, green, amber, orange); zone 5
     is off the running scale, since coral means running and the error red is THEME.danger. */
  const Z4 = THEME.hrZoneHard;
  const Z5 = THEME.hrZoneMax;

  it("zone 5 is neither the running coral nor the error red", () => {
    expect(distance(Z5, THEME.running, "normal")).toBeGreaterThanOrEqual(15);
    expect(distance(Z5, THEME.danger, "normal")).toBeGreaterThanOrEqual(15);
  });

  it("zone 4 against zone 5 keeps at least what it had against coral", () => {
    // Zone 4's amber against coral measured 18.9 at deutan 100.
    expect(distance(Z4, Z5, "deutan")).toBeGreaterThanOrEqual(18.9);
    expect(distance(Z4, Z5, "protan")).toBeGreaterThanOrEqual(18.9);
    expect(distance(Z4, Z5, "normal")).toBeGreaterThanOrEqual(20);
  });

  it("zone 5 is no nearer another zone than main's two ambers are", () => {
    // Zones 3 and 4 measured 9.6 at deutan 100 as two ambers, the weakest
    // pair the scale has had.
    for (const z of [THEME.teal, THEME.success, THEME.amberLight])
      for (const v of ["deutan", "protan"] as const)
        expect(distance(z, Z5, v)).toBeGreaterThanOrEqual(9.6);
  });

  it("zone 4 stands apart from zone 3 beside it", () => {
    // The settings bar draws the two side by side. As two ambers they were
    // 12.2 apart on the run and 7.4 in settings.
    expect(distance(THEME.amberLight, Z4, "normal")).toBeGreaterThanOrEqual(20);
    for (const v of ["deutan", "protan"] as const)
      expect(distance(THEME.amberLight, Z4, v)).toBeGreaterThanOrEqual(9.6);
    expect(contrast(Z4, THEME.surface)).toBeGreaterThanOrEqual(3);
    expect(contrast(Z4, "#ffffff")).toBeGreaterThanOrEqual(3);
  });

  it("zone 5's dot clears 3:1 on the stats pill", () => {
    // The pill is 4% white over the sheet's card.
    expect(
      contrast(Z5, mix("#ffffff", THEME.surface, 0.04))
    ).toBeGreaterThanOrEqual(3);
  });

  it("the zone is a dot beside its name, and the bpm keeps the stat colour", () => {
    const sheet = readFileSync(
      resolve(process.cwd(), "src/components/run/RunBottomSheet.tsx"),
      "utf8"
    );
    expect(sheet).toContain("background: zoneColour");
    expect(sheet).not.toMatch(/color:\s*(zoneColour|ZONE_COLOR)/);
  });

  it("the run sheet reads its zones from those tokens", () => {
    const sheet = readFileSync(
      resolve(process.cwd(), "src/components/run/RunBottomSheet.tsx"),
      "utf8"
    );
    for (const z of [
      "1: THEME.teal",
      "2: THEME.success",
      "3: THEME.amberLight",
      "4: THEME.hrZoneHard",
      "5: THEME.hrZoneMax",
    ])
      expect(sheet).toContain(z);
  });
});

describe("coral means running only", () => {
  it("an error is red, not the running coral", () => {
    expect(THEME.danger).not.toBe(THEME.running);
    expect(THEME.semantic.negative).toBe(THEME.danger);
    expect(
      distance(THEME.danger, THEME.running, "normal")
    ).toBeGreaterThanOrEqual(10);
  });

  it("the live run's behind chip is neutral", () => {
    const chip = readFileSync(
      resolve(process.cwd(), "src/components/run/GhostDeltaChip.tsx"),
      "utf8"
    );
    expect(chip).not.toMatch(/THEME\.(danger|running)/);
  });
});
