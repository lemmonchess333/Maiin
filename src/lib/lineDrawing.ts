/**
 * What a drawn line chart needs worked out: an axis of round numbers, and a
 * smooth path through the points that never goes past one it has not
 * reached.
 */

export interface NiceAxis {
  lo: number;
  hi: number;
  /** Round values inside the band, lowest first. */
  ticks: number[];
}

/** Steps a person counts in: 1, 2, 2.5 and 5, at any size. */
const STEPS = [1, 2, 2.5, 5, 10];

/**
 * A band round the values with about `count` round lines in it. The line
 * keeps clear of both edges, and values that never moved sit mid-height
 * rather than along the bottom. Never below nought: nothing this draws can
 * be.
 */
export function niceAxis(values: readonly number[], count = 4): NiceAxis {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return { lo: 0, hi: 1, ticks: [0, 1] };
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  // A level line gets a band a tenth of its own height either side.
  const span = max - min || Math.max(Math.abs(max) * 0.2, 2);
  const pad = max === min ? span / 2 : span * 0.16;
  const lo = Math.max(0, min - pad);
  const hi = max + pad;
  const rough = (hi - lo) / count;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = size * (STEPS.find((s) => s * size >= rough) ?? 10);
  const ticks: number[] = [];
  for (let n = Math.ceil(lo / step); n * step <= hi; n += 1)
    // The step's own places, so 0.1 + 0.2 is written 0.3.
    ticks.push(Number((n * step).toPrecision(12)));
  return { lo, hi, ticks };
}

/**
 * An SVG path through the points, left to right, by monotone cubic
 * interpolation (Fritsch and Carlson): between two sessions the line stays
 * between their two values, so it never draws a best nobody lifted.
 */
export function monotonePath(points: readonly (readonly [number, number])[]) {
  const n = points.length;
  if (n === 0) return "";
  const at = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  if (n === 1) return `M${at(...points[0])}`;
  const dx = points.slice(1).map((p, i) => p[0] - points[i][0]);
  const slope = points
    .slice(1)
    .map((p, i) => (dx[i] === 0 ? 0 : (p[1] - points[i][1]) / dx[i]));
  const lean = points.map((_, i) => {
    if (i === 0) return slope[0];
    if (i === n - 1) return slope[n - 2];
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return points
    .map(([x, y], i) => {
      if (i === 0) return `M${at(x, y)}`;
      const [px, py] = points[i - 1];
      const third = dx[i - 1] / 3;
      return `C${at(px + third, py + lean[i - 1] * third)} ${at(x - third, y - lean[i] * third)} ${at(x, y)}`;
    })
    .join("");
}
