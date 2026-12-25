/**
 * The light a run was run in: where the sun stood half way through it, and
 * the one of five looks that goes with that. Five and not a blend between
 * them, because each is held to its contrasts by a test and a blend could
 * not be.
 */

export type LightName = "night" | "dawn" | "day" | "golden" | "dusk";
export type Rgb = [number, number, number];

/** Degrees: from north, clockwise, and above the horizon. */
export interface Sun {
  azimuth: number;
  altitude: number;
}

/** What a light asks of the line drawn in it: by day the city is paler than
 *  the line's own light, which then washes it out. */
export interface LineLook {
  /** How much of what lies under it goes dark, 0 to 1: a pale roof gives it
   *  less to stand out on than a dark street. */
  casing: number;
  /** How much light it gives off. */
  light: number;
  /** How pale it is down its middle. */
  ridge: number;
  /** How long the pale end behind the runner is, times its usual length. */
  tail: number;
}

export interface Palette {
  ground: string;
  grass: string;
  wood: string;
  /** No other colour on the map may be this one: the light on the water
   *  finds its water by it (`cityPatch.ts`). */
  water: string;
  roadMinor: string;
  roadMajor: string;
  path: string;
  /** A building's own colour by its height: at the street, 40, 110, 220 m. */
  walls: readonly [string, string, string, string];
  /** What the sun, or the moon, puts on a wall that faces it, and how much
   *  of a building's light it is, 0 to 1. The rest is the sky's, on every
   *  wall: a street has a warm side and a cool one. */
  sunlight: string;
  sunPower: number;
  skylight: string;
  high: string;
  /** The sky at the horizon under the sun, and with it behind you. The far
   *  city fades into the same colour. */
  horizon: string;
  away: string;
  glow: string;
  /** How many are out and how many are lit, 0 to 1. */
  stars: number;
  windows: number;
  /** How the run's line is drawn in it. */
  line: LineLook;
}

export interface FlightLight extends Palette {
  name: LightName;
  sun: Sun;
}

/** The run's own colours, the same in every light. */
export const LINE = {
  trail: "#FF5D7A",
  /** The warm end just behind the runner. It was amber until gold came to
   *  mean the fastest kilometre. */
  tail: "#FFF1DE",
  /** The fastest kilometre, and nothing else. */
  best: "#FFC44D",
  runner: "#FFFFFF",
} as const;

export const LIGHTS: Record<LightName, Palette> = {
  night: {
    ground: "#15182F",
    grass: "#16303A",
    wood: "#122731",
    water: "#0F2444",
    roadMinor: "#2A2F57",
    roadMajor: "#4B4F86",
    path: "#343962",
    walls: ["#343757", "#40436A", "#50527C", "#62618C"],
    sunlight: "#C9D0F5",
    sunPower: 0.25,
    skylight: "#9A9FC8",
    high: "#0E1230",
    horizon: "#3B3F78",
    away: "#23264F",
    glow: "#5A5FA8",
    stars: 1,
    windows: 1,
    line: { casing: 0.35, light: 0.5, ridge: 0.34, tail: 1 },
  },
  dawn: {
    ground: "#2B3B55",
    grass: "#2D4857",
    wood: "#263F4D",
    water: "#34486F",
    roadMinor: "#444E7A",
    roadMajor: "#6C76A6",
    path: "#4F5985",
    walls: ["#525C8A", "#6B709F", "#9A84A8", "#D3A2A6"],
    sunlight: "#FFC4A2",
    sunPower: 0.55,
    skylight: "#A9AED2",
    high: "#46578C",
    horizon: "#FFC9A3",
    away: "#8E8FBE",
    glow: "#FFB48A",
    stars: 0.25,
    windows: 0.35,
    line: { casing: 0.8, light: 0.2, ridge: 0.3, tail: 1 },
  },
  day: {
    ground: "#36494D",
    grass: "#375848",
    wood: "#2E4C41",
    water: "#1F5273",
    roadMinor: "#42545D",
    roadMajor: "#71858F",
    path: "#54686F",
    walls: ["#575F69", "#626971", "#73767C", "#888887"],
    sunlight: "#FFEAC8",
    sunPower: 0.5,
    skylight: "#B6C8DC",
    high: "#4C8AB9",
    horizon: "#CFE5EF",
    away: "#AACDE2",
    glow: "#FFF6DE",
    stars: 0,
    windows: 0,
    line: { casing: 0.84, light: 0.08, ridge: 0.3, tail: 0.6 },
  },
  golden: {
    ground: "#46443F",
    grass: "#4F533C",
    wood: "#424733",
    water: "#2E4560",
    roadMinor: "#5A4E60",
    roadMajor: "#8A7480",
    path: "#66586A",
    walls: ["#6F666F", "#807472", "#9A8173", "#B59A7C"],
    sunlight: "#FFCF98",
    sunPower: 0.58,
    skylight: "#B2AEC8",
    high: "#6C7FA8",
    horizon: "#FFC078",
    away: "#E3B79A",
    glow: "#FFB255",
    stars: 0,
    windows: 0.15,
    line: { casing: 0.82, light: 0.12, ridge: 0.28, tail: 0.7 },
  },
  dusk: {
    ground: "#2A2350",
    grass: "#2B4A5A",
    wood: "#23404E",
    water: "#2E3676",
    roadMinor: "#463B7C",
    roadMajor: "#6D5AA6",
    path: "#5A4C93",
    walls: ["#584C96", "#7461B0", "#AA76AE", "#D49A92"],
    sunlight: "#FFB283",
    sunPower: 0.55,
    skylight: "#BDA8CE",
    high: "#3B2F80",
    horizon: "#FF9D6E",
    away: "#80579A",
    glow: "#FF9E59",
    stars: 0.5,
    windows: 0.7,
    line: { casing: 0.58, light: 0.5, ridge: 0.34, tail: 1 },
  },
};

const RAD = Math.PI / 180;

/** Where the sun stood over a place, to about a hundredth of a degree: the
 *  almanac's short form, which is good for a century either side of 2000. */
export function sunAt(epochMs: number, lat: number, lon: number): Sun {
  const days = epochMs / 86_400_000 - 10_957.5; // from noon, 1 January 2000
  const anomaly = (357.529 + 0.98560028 * days) * RAD;
  const longitude =
    (280.459 +
      0.98564736 * days +
      1.915 * Math.sin(anomaly) +
      0.02 * Math.sin(2 * anomaly)) *
    RAD;
  const tilt = (23.439 - 3.6e-7 * days) * RAD;
  const ascension = Math.atan2(
    Math.cos(tilt) * Math.sin(longitude),
    Math.cos(longitude)
  );
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const hour = (280.46061837 + 360.98564736629 * days + lon) * RAD - ascension;
  const here = lat * RAD;
  const altitude = Math.asin(
    Math.sin(here) * Math.sin(declination) +
      Math.cos(here) * Math.cos(declination) * Math.cos(hour)
  );
  const azimuth = Math.atan2(
    -Math.sin(hour),
    Math.tan(declination) * Math.cos(here) - Math.sin(here) * Math.cos(hour)
  );
  return {
    azimuth: (azimuth / RAD + 360) % 360,
    altitude: altitude / RAD,
  };
}

export function lightNameFor({ azimuth, altitude }: Sun): LightName {
  if (altitude < -8) return "night";
  if (altitude < 3) return azimuth < 180 ? "dawn" : "dusk";
  return altitude < 14 ? "golden" : "day";
}

/** Just set, in the west: the look the owner approved on 22 December 2026,
 *  for a run that does not say when it was. */
const NO_TIME: Sun = { azimuth: 262, altitude: -1 };
/** Before this a time is a counter from zero, not a date. */
const YEAR_2000_MS = 946_684_800_000;

/** When the run set off, or null for one that does not say. */
export function setOffAt(
  points: readonly { timestamp: number }[]
): Date | null {
  const from = points[0]?.timestamp;
  return from > YEAR_2000_MS ? new Date(from) : null;
}

/** The light half way through the run: the one most of it had, where the
 *  start's would call a run into the dark a sunset. */
export function lightFor(
  points: readonly { lat: number; lon: number; timestamp: number }[]
): FlightLight {
  const from = points[0]?.timestamp;
  const to = points[points.length - 1]?.timestamp;
  const half = (from + to) / 2;
  const there =
    setOffAt(points) && Number.isFinite(to)
      ? (points.find(({ timestamp }) => timestamp >= half) ?? points[0])
      : null;
  const sun = there ? sunAt(half, there.lat, there.lon) : NO_TIME;
  const name = lightNameFor(sun);
  return { ...LIGHTS[name], name, sun };
}

export const rgb = (hex: string): Rgb => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];

export const blend = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** The sky's colour at the horizon, and the far city's with it, looking
 *  this way: warm towards the sun and cool away from it. */
export function hazeTowards(
  { horizon, away, sun }: Pick<FlightLight, "horizon" | "away" | "sun">,
  bearing: number
): Rgb {
  const towards = 0.5 + 0.5 * Math.cos((bearing - sun.azimuth) * RAD);
  return blend(rgb(away), rgb(horizon), towards * towards);
}
