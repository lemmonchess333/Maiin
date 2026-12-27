import { inWords } from "@/lib/inWords";

/**
 * The weekly print: the picture "Share your week" makes (owner, 27 December
 * 2026, DESIGN_DECISIONS §14bf). A field of fine lines with a peak for each
 * session, as tall as its minutes, on the day it was done.
 *
 * Everything here is numbers and path data. A card is turned into a picture
 * by the browser copying its DOM, which cannot be trusted with a mask, a
 * gradient or a filter that is looked up by its id, so there are none: a
 * line that a nearer one stands before is left undrawn, and a line that
 * changes colour is cut into pieces.
 */

/** One session of the week. */
export interface PrintSession {
  /** 0 for Monday to 6 for Sunday. */
  day: number;
  sport: "lift" | "run";
  /** Null for one saved without its time, or marked done by hand: it has a
   *  small peak and no figure. */
  minutes: number | null;
}

/** The minutes a full-height peak stands for. The same on every card, so a
 *  quiet week looks quiet; a longer session stretches its own week's. */
export const FULL_MINUTES = 100;
/** How tall a session with no time stands, as a share of the height. */
const NO_TIME = 0.07;

/** How many lines there are, and the room between them, in card px. */
const LINES = 30;
const LINE_GAP = 8;
/** What the lines under the peaks take. */
const DEPTH = LINES * LINE_GAP + 8;
/** The room kept over the tallest peak for its minutes. */
const HEAD = 72;

export interface PrintSize {
  width: number;
  height: number;
}

export interface PrintInks {
  /** The lines where nothing was done. */
  base: string;
  lift: string;
  run: string;
}

/** Pieces of line that share a colour and an opacity, as one path. */
export interface PrintStroke {
  d: string;
  colour: string;
  opacity: number;
  /** The back line, which the peaks are read along. */
  top: boolean;
}

/** A session's minutes, and where they are written. */
export interface PrintLabel {
  x: number;
  y: number;
  minutes: number;
}

interface Peak {
  x: number;
  /** Its height over the ground, in px. */
  height: number;
  /** Half its width at the back line, in px. */
  spread: number;
  sport: "lift" | "run";
  minutes: number | null;
}

/** Each session's place: the middle of its day, or side by side round it. */
function peaksOf(sessions: readonly PrintSession[], size: PrintSize): Peak[] {
  const dayWidth = size.width / 7;
  const room = groundOf(size) - HEAD;
  const full = Math.max(FULL_MINUTES, ...sessions.map((s) => s.minutes ?? 0));
  const seen = new Map<number, number>();
  return sessions.map((session) => {
    const together = sessions.filter((s) => s.day === session.day).length;
    const nth = seen.get(session.day) ?? 0;
    seen.set(session.day, nth + 1);
    // Two stand 0.62 of a day apart; more share about the same stretch.
    const at = together > 1 ? (nth / (together - 1) - 0.5) * 0.62 : 0;
    return {
      x: (session.day + 0.5 + at * Math.min(1.3, together / 2)) * dayWidth,
      height: room * (session.minutes ? session.minutes / full : NO_TIME),
      spread: together > 2 ? 13 : together > 1 ? 18 : 24,
      sport: session.sport,
      minutes: session.minutes,
    };
  });
}

/** Where the back line lies on a rest day. */
const groundOf = (size: PrintSize) => size.height - DEPTH;

/** How much of each end the lines fade out over. */
const FADE = 0.05;

/** Where to measure the lines: close together on a peak, where they curve,
 *  and at the ends, where they fade, and far apart on the flat. Each peak's
 *  own top is one of the places, so it stands its full height. */
function measureAt(peaks: readonly Peak[], width: number): number[] {
  const at = new Set([...peaks.map((p) => p.x), width]);
  for (let x = 0; x < width;) {
    at.add(x);
    const close =
      Math.min(x, width - x) < width * (FADE + 0.02) ||
      peaks.some((p) => Math.abs(x - p.x) < p.spread * 5);
    x += close ? 4 : 16;
  }
  return [...at].sort((a, b) => a - b);
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));

function mix(from: string, to: string, share: number): string {
  const channel = (hex: string, i: number) =>
    parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const part = (i: number) =>
    Math.round(channel(from, i) + (channel(to, i) - channel(from, i)) * share);
  return `rgb(${part(0)}, ${part(1)}, ${part(2)})`;
}

const COLOUR_STEPS = 8;
const OPACITY_STEPS = 10;

/** The lines of the print, back to front. */
export function printStrokes(
  sessions: readonly PrintSession[],
  size: PrintSize,
  inks: PrintInks
): PrintStroke[] {
  const peaks = peaksOf(sessions, size);
  const ground = groundOf(size);
  const xs = measureAt(peaks, size.width);

  /** A line's height at each place: the peaks fall away and spread a little
   *  from the back line to the front one, over a faint ripple. */
  const lines = Array.from({ length: LINES }, (_, k) => {
    const share = (1 - k / (LINES - 1)) ** 1.7;
    return xs.map((x) => {
      const ripple =
        Math.sin(x / 68 + k * 0.16) * 2.6 + Math.sin(x / 28 - k * 0.2) * 0.9;
      const lift = peaks.reduce(
        (sum, p) =>
          sum +
          p.height *
            Math.exp(-(((x - p.x) / (p.spread * (1 + k * 0.034))) ** 2)),
        0
      );
      return ground + k * LINE_GAP + ripple - lift * share;
    });
  });

  /* The colour at each place: the nearest session's, fading to the base's
     over its foot. */
  const tints = xs.map((x) => {
    let best = { sport: "lift" as "lift" | "run", step: 0 };
    for (const p of peaks) {
      const share = clamp(
        (p.spread * 2.3 - Math.abs(x - p.x)) / (p.spread * 1.35)
      );
      const step = Math.round(share * COLOUR_STEPS);
      if (step > best.step) best = { sport: p.sport, step };
    }
    return best;
  });

  const paths = new Map<string, PrintStroke>();
  /** The highest any nearer line stands at each place. */
  const nearer = xs.map(() => Infinity);
  for (let k = LINES - 1; k >= 0; k--) {
    const strength = k === 0 ? 1 : 0.95 - (k / LINES) * 0.6;
    let open: string | null = null;
    xs.forEach((x, i) => {
      const y = lines[k][i];
      if (y > nearer[i]) {
        open = null;
        return;
      }
      const ends = clamp(Math.min(x, size.width - x) / (size.width * FADE));
      const step = Math.round(strength * ends * OPACITY_STEPS);
      const { sport, step: tint } = tints[i];
      const key = `${k === 0}|${tint ? sport : ""}|${tint}|${step}`;
      const point = `${x.toFixed(1)} ${y.toFixed(1)}`;
      let stroke = paths.get(key);
      if (!stroke) {
        stroke = {
          d: "",
          colour: mix(inks.base, inks[sport], tint / COLOUR_STEPS),
          opacity: step / OPACITY_STEPS,
          top: k === 0,
        };
        paths.set(key, stroke);
      }
      if (open === key) stroke.d += `L${point}`;
      else {
        // Carried on from the last place, so a change of colour has no gap.
        const from =
          open !== null
            ? `M${xs[i - 1].toFixed(1)} ${lines[k][i - 1].toFixed(1)}L`
            : "M";
        stroke.d += `${from}${point}`;
      }
      open = key;
    });
    lines[k].forEach((y, i) => {
      nearer[i] = Math.min(nearer[i], y);
    });
  }
  return [...paths.values()].filter((stroke) => stroke.opacity > 0);
}

/** About how wide a figure in the labels' size is, and how tall. */
const LABEL_DIGIT = 22;
const LABEL_HEIGHT = 44;

/** Each session's minutes, over its peak. Two that would sit on each other
 *  are stacked. */
export function printLabels(
  sessions: readonly PrintSession[],
  size: PrintSize
): PrintLabel[] {
  const placed: PrintLabel[] = [];
  const width = (minutes: number) => String(minutes).length * LABEL_DIGIT;
  for (const peak of peaksOf(sessions, size)) {
    if (peak.minutes === null) continue;
    const label = {
      x: peak.x,
      y: groundOf(size) - peak.height - 24,
      minutes: peak.minutes,
    };
    const clash = (other: PrintLabel) =>
      Math.abs(other.x - label.x) <
        (width(other.minutes) + width(label.minutes)) / 2 + 4 &&
      Math.abs(other.y - label.y) < LABEL_HEIGHT;
    for (let other = placed.find(clash); other; other = placed.find(clash))
      label.y = other.y - LABEL_HEIGHT;
    placed.push(label);
  }
  return placed;
}

const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/** The title's first line on a week with one double. */
export const A_DOUBLE = "A double";

/**
 * What the print is headed, over two lines: the week's one double ("A
 * double / on Friday"), else how many sessions it held ("Six / sessions").
 */
export function printTitle(
  sessions: readonly PrintSession[],
  count: number
): [string, string] {
  const perDay = DAY_NAMES.map(
    (_, day) => sessions.filter((s) => s.day === day).length
  );
  const doubles = perDay.flatMap((n, day) => (n === 2 ? [day] : []));
  if (doubles.length === 1 && !perDay.some((n) => n > 2))
    return [A_DOUBLE, `on ${DAY_NAMES[doubles[0]]}`];
  const words = inWords(count);
  return [
    words.charAt(0).toUpperCase() + words.slice(1),
    count === 1 ? "session" : "sessions",
  ];
}

/** The print read out: "Monday, 52-minute lift. Tuesday, 34-minute run." */
export function printWords(
  sessions: readonly PrintSession[],
  withMinutes = true
): string {
  return sessions
    .map(({ day, sport, minutes }) => {
      const time = withMinutes && minutes !== null ? `${minutes}-minute ` : "";
      return `${DAY_NAMES[day]}, ${time}${sport}.`;
    })
    .join(" ");
}
