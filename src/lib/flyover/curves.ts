/**
 * The curves a flight's camera is planned on: a value every thirtieth of a
 * second, over the whole film. Everything here looks both ways along the
 * film, which a camera worked out frame by frame cannot: it can start to
 * turn before the corner, and nothing it smooths comes late.
 */

export const HZ = 30;
/** Seconds between one value and the next. */
export const DT = 1 / HZ;

export const clamp = (x: number, low: number, high: number) =>
  Math.max(low, Math.min(high, x));

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** 0 to 1, gently at each end: what the shaders have of their own. */
export function smoothstep(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

/** 0 to 1 with no speed and no push at either end (Perlin's). */
export function smoother(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * t * (t * (6 * t - 15) + 10);
}
/** Its fastest is this many times its average: how long a move has to take
 *  to stay under a speed. */
export const SMOOTHER_PEAK = 1.875;

/** Rises over `inSec`, holds for `holdSec` about `centre`, falls over
 *  `outSec`. */
export function plateau(
  t: number,
  centre: number,
  holdSec: number,
  inSec: number,
  outSec: number
): number {
  const from = centre - holdSec / 2;
  const to = centre + holdSec / 2;
  return (
    smoother((t - from + inSec) / inSec) * (1 - smoother((t - to) / outSec))
  );
}

/** The shortest way round from `a` to `b`, degrees. */
export const turnBetween = (a: number, b: number) =>
  ((((b - a) % 360) + 540) % 360) - 180;

export const peak = (curve: ArrayLike<number>) => {
  let most = 0;
  for (let i = 0; i < curve.length; i++)
    most = Math.max(most, Math.abs(curve[i]));
  return most;
};

/** How fast a curve changes, a second. */
export function rateOf(curve: ArrayLike<number>): Float64Array {
  const rate = new Float64Array(Math.max(0, curve.length - 1));
  for (let i = 0; i < rate.length; i++)
    rate[i] = (curve[i + 1] - curve[i]) / DT;
  return rate;
}

const PASSES = 4;

/** Smoothed as a Gaussian of `sigmaSec` would, near enough: four running
 *  means, so a long film costs no more a second than a short one. */
export function smoothed(
  curve: ArrayLike<number>,
  sigmaSec: number
): Float64Array {
  const n = curve.length;
  const half = (Math.sqrt((12 * (sigmaSec / DT) ** 2) / PASSES + 1) - 1) / 2;
  const whole = Math.floor(half);
  const part = half - whole;
  const pad = PASSES * (whole + 2);
  let from = Float64Array.from(
    { length: n + 2 * pad },
    (_, i) => curve[clamp(i - pad, 0, n - 1)]
  );
  for (let pass = 0; pass < PASSES; pass++) {
    const to = Float64Array.from(from);
    const last = from.length - 1;
    let sum = 0;
    for (let i = 0; i < 2 * whole + 1; i++) sum += from[i];
    for (let i = whole; i < from.length - whole; i++) {
      const before = from[Math.max(0, i - whole - 1)];
      const after = from[Math.min(last, i + whole + 1)];
      to[i] = (sum + part * (before + after)) / (2 * half + 1);
      sum += after - from[i - whole];
    }
    from = to;
  }
  return from.slice(pad, pad + n);
}

/**
 * The calmest curve that still follows `target` where `trust` says it is
 * worth following: the least of
 *
 *   trust (curve - target)^2 + turning (curve' - drift)^2 + jerking (curve'')^2
 *
 * summed over the film. `drift` is how fast it goes of its own accord with
 * nothing to follow. One set of linear equations, five wide, so it costs
 * the same few passes however long the film is.
 */
export function calmest(
  target: ArrayLike<number>,
  trust: ArrayLike<number>,
  drift: ArrayLike<number>,
  turning: number,
  jerking: number
): Float64Array {
  const n = target.length;
  const mid = new Float64Array(n);
  const one = new Float64Array(n);
  const two = new Float64Array(n);
  const right = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    mid[i] = trust[i] + 1e-9;
    right[i] = trust[i] * target[i];
  }
  for (let i = 0; i + 1 < n; i++) {
    // The first tenth of a second is held still: a film opens at rest.
    const cost = (turning + (i * DT < 0.1 ? 1e4 : 0)) / DT ** 2;
    mid[i] += cost;
    mid[i + 1] += cost;
    one[i] -= cost;
    right[i] -= cost * drift[i] * DT;
    right[i + 1] += cost * drift[i] * DT;
  }
  const cost = jerking / DT ** 4;
  for (let i = 0; i + 2 < n; i++) {
    mid[i] += cost;
    mid[i + 1] += 4 * cost;
    mid[i + 2] += cost;
    one[i] -= 2 * cost;
    one[i + 1] -= 2 * cost;
    two[i] += cost;
  }
  // L D L', worked in place on the five diagonals.
  const d = new Float64Array(n);
  const l1 = new Float64Array(n);
  const l2 = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    d[i] =
      mid[i] -
      (i > 0 ? l1[i - 1] ** 2 * d[i - 1] : 0) -
      (i > 1 ? l2[i - 2] ** 2 * d[i - 2] : 0);
    if (i + 1 < n)
      l1[i] = (one[i] - (i > 0 ? l1[i - 1] * l2[i - 1] * d[i - 1] : 0)) / d[i];
    if (i + 2 < n) l2[i] = two[i] / d[i];
  }
  for (let i = 0; i < n; i++)
    right[i] -=
      (i > 0 ? l1[i - 1] * right[i - 1] : 0) +
      (i > 1 ? l2[i - 2] * right[i - 2] : 0);
  for (let i = 0; i < n; i++) right[i] /= d[i];
  for (let i = n - 1; i >= 0; i--)
    right[i] -=
      (i + 1 < n ? l1[i] * right[i + 1] : 0) +
      (i + 2 < n ? l2[i] * right[i + 2] : 0);
  return right;
}

/**
 * The curve at any moment, on a cubic B-spline through its values: its speed
 * and its push have no steps in them at any frame rate, a phone's 60 or 120
 * or a video's 30. It starts and ends exactly on the first value and the
 * last, and a curve that never falls is never read falling.
 */
export function readCurve(curve: ArrayLike<number>, sec: number): number {
  const last = curve.length - 1;
  const at = clamp(sec / DT, 0, last);
  const i = Math.min(last - 1, Math.floor(at));
  const u = at - i;
  const value = (k: number) =>
    k < 0
      ? 2 * curve[0] - curve[1]
      : k > last
        ? 2 * curve[last] - curve[last - 1]
        : curve[k];
  return onSpline(value, i, u);
}

/** `u` of the way from the `i`th value to the next, on that spline. */
export const onSpline = (
  value: (i: number) => number,
  i: number,
  u: number
): number =>
  ((1 - u) ** 3 * value(i - 1) +
    (3 * u ** 3 - 6 * u * u + 4) * value(i) +
    (-3 * u ** 3 + 3 * u * u + 3 * u + 1) * value(i + 1) +
    u ** 3 * value(i + 2)) /
  6;
