/**
 * What each haptic feels like, as data: the shapes the phone plays and
 * which one wins when two are asked for at once.
 *
 * Capacitor's `vibrate` starts a new haptic engine on iPhone and plays a
 * full-strength buzz for as long as asked, so a pattern of taps (the rest
 * timer's `[200, 100, 200]`) is one 400 ms buzz, and logging a set, a new
 * best and finishing a session would all feel the same. Here each moment
 * that matters has its own shape, built from the two things Core Haptics
 * plays: a tap (a transient, felt as a click or a knock) and a buzz (a
 * continuous vibration, which can swell or fade).
 * Sharpness runs from a dull thump (0) to a crisp click (1).
 *
 * `ios/App/App/TroposHapticsPlugin.swift` plays these shapes as they are
 * written here; the web and Capacitor's plugin get the nearest thing they
 * can play (`vibrateFor`, `FALLBACK`).
 */

/** One tap or buzz, timed from the start of its shape, in seconds. */
export interface HapticEvent {
  kind: "tap" | "buzz";
  at: number;
  /** A buzz's length in seconds. A tap has none. */
  duration?: number;
  intensity: number;
  sharpness: number;
}

/** A point on the strength curve laid over a whole shape, which is how a
 *  buzz swells or fades: `value` multiplies every event's intensity. */
export interface HapticCurvePoint {
  at: number;
  value: number;
}

export interface HapticShape {
  events: HapticEvent[];
  curve?: HapticCurvePoint[];
}

/** The phone's own feedback: a press, a value moving, an outcome. */
export type HapticFeedback =
  | "light"
  | "medium"
  | "heavy"
  | "soft"
  | "rigid"
  | "select"
  | "success"
  | "warning"
  | "error";

/** The moments that get a shape of their own. */
export type HapticSignature =
  | "tick"
  | "go"
  | "split"
  | "setLogged"
  | "newBest"
  | "restOver"
  | "intervalHard"
  | "intervalEasy"
  | "finish";

export type HapticName = HapticFeedback | HapticSignature;

/** A name, or the old forms still accepted: a length in ms (a press of
 *  that weight) and an on/off list in ms (taps and buzzes at those times). */
export type HapticPattern = HapticName | number | number[];

const tap = (
  at: number,
  intensity: number,
  sharpness: number
): HapticEvent => ({
  kind: "tap",
  at,
  intensity,
  sharpness,
});

const buzz = (
  at: number,
  duration: number,
  intensity: number,
  sharpness: number
): HapticEvent => ({ kind: "buzz", at, duration, intensity, sharpness });

export const SIGNATURES: Record<HapticSignature, HapticShape> = {
  /** A countdown's 3, 2 and 1: one crisp click. */
  tick: { events: [tap(0, 0.55, 0.75)] },
  /** Go: a hard knock and a short rumble that dies away. */
  go: {
    events: [tap(0, 1, 0.5), buzz(0.02, 0.22, 0.7, 0.25)],
    curve: [
      { at: 0, value: 1 },
      { at: 0.24, value: 0 },
    ],
  },
  /** A run split (km, mile, or time mark): two crisp rising taps. */
  split: {
    events: [tap(0, 0.8, 0.55), tap(0.11, 0.9, 0.65)],
  },
  /** A set ticked off: a dull clunk and its rebound, like a bar set down. */
  setLogged: { events: [tap(0, 0.95, 0.2), tap(0.075, 0.4, 0.15)] },
  /** A new best: three taps climbing, then a shimmer that fades. */
  newBest: {
    events: [
      tap(0, 0.5, 0.45),
      tap(0.09, 0.72, 0.6),
      tap(0.18, 1, 0.75),
      buzz(0.2, 0.4, 0.55, 0.4),
    ],
    curve: [
      { at: 0, value: 1 },
      { at: 0.2, value: 1 },
      { at: 0.6, value: 0 },
    ],
  },
  /** Rest is over: two firm pulses, strong enough to feel in a pocket. */
  restOver: {
    events: [buzz(0, 0.13, 0.95, 0.45), buzz(0.24, 0.13, 0.95, 0.45)],
  },
  /** A hard interval starts: three fast, hard knocks. */
  intervalHard: {
    events: [tap(0, 1, 0.65), tap(0.11, 1, 0.65), tap(0.22, 1, 0.65)],
  },
  /** A recovery starts: one long, soft swell. */
  intervalEasy: {
    events: [buzz(0, 0.45, 0.75, 0.15)],
    curve: [
      { at: 0, value: 0.4 },
      { at: 0.15, value: 1 },
      { at: 0.45, value: 0 },
    ],
  },
  /** A session finished: a heavy landing and a rumble that rolls off. */
  finish: {
    events: [tap(0, 1, 0.3), buzz(0.03, 0.7, 0.85, 0.2), tap(0.42, 0.55, 0.45)],
    curve: [
      { at: 0, value: 1 },
      { at: 0.1, value: 0.9 },
      { at: 0.73, value: 0 },
    ],
  },
};

/** Which haptic wins when several are asked for in the same moment, and
 *  which a playing shape lets through: a shape keeps out anything that
 *  ranks below it until it has finished. */
export const PRIORITY: Record<HapticName, number> = {
  finish: 100,
  newBest: 95,
  setLogged: 90,
  restOver: 88,
  go: 85,
  intervalHard: 84,
  intervalEasy: 83,
  split: 82,
  error: 80,
  warning: 78,
  success: 75,
  tick: 70,
  heavy: 60,
  medium: 50,
  rigid: 45,
  select: 40,
  light: 30,
  soft: 20,
};

/** An on/off list ranks with a countdown's tick: above a press, below an
 *  outcome. */
export const LIST_PRIORITY = 72;

export function isSignature(name: string): name is HapticSignature {
  return Object.prototype.hasOwnProperty.call(SIGNATURES, name);
}

/** How long a shape plays, in seconds. */
export function shapeLength(shape: HapticShape): number {
  let end = 0;
  for (const e of shape.events) end = Math.max(end, e.at + (e.duration ?? 0));
  for (const p of shape.curve ?? []) end = Math.max(end, p.at);
  return end;
}

/** A length in ms, as the old calls gave it, read as a press of that
 *  weight. A 10 ms "tick" was always meant as a light tap; on iPhone it
 *  played a full-strength buzz. */
export function pressForLength(ms: number): "light" | "medium" | "heavy" {
  if (ms <= 15) return "light";
  if (ms <= 60) return "medium";
  return "heavy";
}

/** An on/off list in ms as a shape: a short "on" is a tap, a longer one a
 *  buzz of that length. */
export function shapeForList(list: number[]): HapticShape {
  const events: HapticEvent[] = [];
  // Whole milliseconds until the end, so 200 + 100 is 0.3 s and not
  // 0.30000000000000004.
  let elapsed = 0;
  list.forEach((ms, i) => {
    const length = Math.max(0, ms);
    if (i % 2 === 0 && length > 0) {
      const at = elapsed / 1000;
      events.push(
        length <= 30 ? tap(at, 0.6, 0.5) : buzz(at, length / 1000, 0.85, 0.4)
      );
    }
    elapsed += length;
  });
  return { events };
}

/** The nearest on/off list `navigator.vibrate` can play for a shape. Only
 *  some Android browsers vibrate; iPhone's Safari never has. */
export function vibrateForShape(shape: HapticShape): number[] {
  const out: number[] = [];
  let cursor = 0;
  const sorted = [...shape.events].sort((a, b) => a.at - b.at);
  for (const e of sorted) {
    const start = Math.round(e.at * 1000);
    const on = e.kind === "tap" ? 12 : Math.round((e.duration ?? 0) * 1000);
    if (out.length === 0) {
      if (start > 0) out.push(0, start);
    } else {
      out.push(Math.max(0, start - cursor));
    }
    out.push(Math.max(1, on));
    cursor = start + on;
  }
  return out;
}

/** What `navigator.vibrate` plays for each name on the web. */
export const VIBRATE: Record<HapticFeedback, number | number[]> = {
  light: 10,
  medium: 25,
  heavy: 50,
  soft: 8,
  rigid: 14,
  select: 5,
  success: [10, 50, 10],
  warning: [30, 40, 30],
  error: [50, 30, 50],
};

/** The nearest thing Capacitor's own plugin can play for a shape, for a
 *  phone without Tropos's: Android, when it comes. */
export const FALLBACK: Record<
  HapticSignature,
  "light" | "medium" | "heavy" | "success" | "warning"
> = {
  tick: "medium",
  go: "heavy",
  split: "medium",
  setLogged: "heavy",
  newBest: "success",
  restOver: "warning",
  intervalHard: "heavy",
  intervalEasy: "medium",
  finish: "success",
};
