import { describe, expect, it } from "vitest";
import {
  nextZoneName,
  outsideCircle,
  tracePath,
  zoneSizeLabel,
} from "@/lib/zonePreview";

describe("tracePath", () => {
  /* At zoom 14 the world is 512 × 2^14 px wide, so a degree of longitude is
     23,301.7 px everywhere, and a degree of latitude that over the cosine. */
  const DEGREE = (512 * 2 ** 14) / 360;

  it("starts at 0,0 and runs east to the right and north up", () => {
    const path = tracePath(
      [
        { lat: 51.5, lon: -0.1 },
        { lat: 51.501, lon: -0.099 },
      ],
      14
    );
    const [, x, y] = /^M0\.0 0\.0L(-?[\d.]+) (-?[\d.]+)$/.exec(path) ?? [];
    expect(Number(x)).toBeCloseTo(DEGREE / 1000, 0);
    expect(Number(y)).toBeCloseTo(
      -DEGREE / 1000 / Math.cos((51.5 * Math.PI) / 180),
      0
    );
  });

  it("doubles with each zoom", () => {
    const run = [
      { lat: 0, lon: 0 },
      { lat: 0, lon: 0.01 },
    ];
    expect(tracePath(run, 14)).toBe("M0.0 0.0L233.0 0.0");
    expect(tracePath(run, 15)).toBe("M0.0 0.0L466.0 0.0");
  });

  it("lifts the pen over a gap in the trace", () => {
    const path = tracePath(
      [
        { lat: 0, lon: 0 },
        { lat: 0, lon: 0.001 },
        { lat: 0, lon: 0.002, breakBefore: true },
        { lat: 0, lon: 0.003 },
      ],
      14
    );
    expect(path.replace(/-?[\d.]+ -?[\d.]+/g, "")).toBe("MLML");
  });

  it("draws nothing for a run with no line", () => {
    expect(tracePath([], 14)).toBe("");
    expect(tracePath([{ lat: 0, lon: 0 }], 14)).toBe("");
  });
});

it("leaves the circle out of what is outside it", () => {
  expect(outsideCircle(40)).toContain("M40.0 0A40.0 40.0");
});

it.each([
  [200, "200 m"],
  [750, "750 m"],
  [1000, "1 km"],
  [1500, "1.5 km"],
])("says %i metres as %s", (radius, words) => {
  expect(zoneSizeLabel(radius)).toBe(words);
});

it("offers the first usual name not taken, and then none", () => {
  expect(nextZoneName([])).toBe("Home");
  expect(nextZoneName(["home "])).toBe("Work");
  expect(nextZoneName(["Gym", "Home"])).toBe("Work");
  expect(nextZoneName(["Home", "Work", "Gym"])).toBe("");
});
