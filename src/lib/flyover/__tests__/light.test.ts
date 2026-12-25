// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  LIGHTS,
  LINE,
  blend,
  hazeTowards,
  lightFor,
  lightNameFor,
  rgb,
  sunAt,
  type Palette,
  type Rgb,
} from "../light";

const at = (iso: string) => Date.parse(iso);

describe("sunAt", () => {
  // Worked by hand from the almanac's own examples.
  it.each([
    ["Greenwich, noon, 1 Jan 2000", "2000-01-01T12:00:00Z", 51.48, 0, 15.5],
    ["Greenwich, midsummer noon", "2026-06-21T12:02:00Z", 51.48, 0, 62.0],
    ["the equator at an equinox sunset", "2026-03-20T18:07:00Z", 0, 0, 0],
    ["Sydney, midsummer noon", "2026-12-21T01:53:00Z", -33.87, 151.21, 79.6],
  ])("has the height of the sun: %s", (_, iso, lat, lon, altitude) => {
    expect(sunAt(at(iso), lat, lon).altitude).toBeCloseTo(altitude, 0);
  });

  it("has its side of the sky", () => {
    expect(sunAt(at("2026-03-20T18:07:00Z"), 0, 0).azimuth).toBeCloseTo(270, 0);
    // Over the south at noon in the north, and over the north in the south.
    expect(sunAt(at("2026-06-21T12:02:00Z"), 51.48, 0).azimuth).toBeCloseTo(
      180,
      -1
    );
    const sydney = sunAt(at("2026-12-21T01:53:00Z"), -33.87, 151.21).azimuth;
    expect(Math.min(sydney, 360 - sydney)).toBeLessThan(5);
  });
});

describe("lightNameFor", () => {
  it.each([
    [-8.01, 100, "night"],
    [-8, 100, "dawn"],
    [-8, 260, "dusk"],
    [2.99, 179, "dawn"],
    [2.99, 181, "dusk"],
    [3, 100, "golden"],
    [13.99, 260, "golden"],
    [14, 180, "day"],
  ] as const)("a sun at %s, azimuth %s, is %s", (altitude, azimuth, name) => {
    expect(lightNameFor({ altitude, azimuth })).toBe(name);
  });
});

describe("lightFor", () => {
  const run = (start: string, minutes: number, lat = 51.5, lon = -0.1) =>
    [0, 0.25, 0.5, 0.75, 1].map((share) => ({
      lat,
      lon,
      timestamp: at(start) + share * minutes * 60_000,
    }));

  it.each([
    ["a winter's morning", run("2026-12-24T07:00:00Z", 40), "dawn"],
    [
      "a winter's early afternoon, with the sun low",
      run("2026-12-24T13:30Z", 30),
      "golden",
    ],
    ["a summer's noon", run("2026-06-14T12:00Z", 30), "day"],
    ["after work in winter", run("2026-12-24T18:30Z", 40), "night"],
    // The sun rises in the east in the south too.
    [
      "Sydney before breakfast",
      run("2027-01-09T18:55Z", 20, -33.9, 151.2),
      "dawn",
    ],
    [
      "Sydney at a winter's noon",
      run("2027-07-10T02:00Z", 30, -33.9, 151.2),
      "day",
    ],
    ["Sydney at sunset", run("2027-07-10T07:00Z", 20, -33.9, 151.2), "dusk"],
  ])("%s", (_, points, name) => {
    expect(lightFor(points).name).toBe(name);
  });

  it("is the light half way through, not the one it started in", () => {
    // Sets off at sunset and comes home in the dark.
    const long = run("2026-12-24T15:45Z", 150);
    expect(lightNameFor(sunAt(long[0].timestamp, 51.5, -0.1))).toBe("dusk");
    expect(lightFor(long).name).toBe("night");
  });

  it("is half way by the clock, however the points fall", () => {
    const points = run("2026-12-24T15:45Z", 150);
    const bunched = [points[0], points[0], points[0], points[4]];
    expect(lightFor(bunched).sun).toEqual(lightFor(points).sun);
  });

  it.each([
    ["no points", []],
    ["no times", [{ lat: 51.5, lon: 0, timestamp: NaN }]],
    [
      "times counted from zero",
      [
        { lat: 51.5, lon: 0, timestamp: 0 },
        { lat: 51.5, lon: 0, timestamp: 3_600_000 },
      ],
    ],
  ])("is dusk, just after sunset, with %s", (_, points) => {
    const light = lightFor(points);
    expect(light.name).toBe("dusk");
    expect(light.sun).toEqual({ azimuth: 262, altitude: -1 });
  });
});

describe("the five looks", () => {
  const luminance = (color: Rgb) => {
    const [r, g, b] = color.map((c) =>
      c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: Rgb, b: Rgb) => {
    const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  };
  /** Against the line's middle, as `ribbonShaders.ts` draws it, in the
   *  run's colour and in its fastest kilometre's. */
  const least = ({ line: { ridge } }: Palette, under: Rgb) =>
    Math.min(
      ...[LINE.trail, LINE.best].map((ink) =>
        contrast(blend(rgb(ink), [1, 1, 1], ridge * 0.9), under)
      )
    );
  const looks = Object.entries(LIGHTS) as [string, Palette][];

  it.each(looks)("%s: the line stands out on the open ground", (_, look) => {
    for (const under of [
      "ground",
      "grass",
      "wood",
      "water",
      "roadMinor",
    ] as const)
      expect(least(look, rgb(look[under])), under).toBeGreaterThanOrEqual(3);
  });

  it.each(looks)("%s: and on what is paler, darkened under it", (_, look) => {
    for (const under of [look.roadMajor, ...look.walls])
      expect(
        least(look, blend(rgb(under), [0, 0, 0], look.line.casing)),
        under
      ).toBeGreaterThanOrEqual(4);
  });

  it.each(looks)("%s: water has a colour of its own", (_, look) => {
    const { water, walls, ...rest } = look;
    expect([...walls, ...Object.values(rest)]).not.toContain(water);
  });

  it("fades the far city into the sky it stands against", () => {
    const { horizon, away } = LIGHTS.dusk;
    const looking = (bearing: number) =>
      hazeTowards(
        { horizon, away, sun: { azimuth: 262, altitude: -1 } },
        bearing
      );
    expect(looking(262)).toEqual(rgb(horizon));
    looking(82).forEach((c, i) => expect(c).toBeCloseTo(rgb(away)[i]));
    // Warmer the nearer it is to the sun.
    expect(looking(230)[0]).toBeGreaterThan(looking(180)[0]);
  });
});
