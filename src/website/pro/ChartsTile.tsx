import type { CSSProperties } from "react";
import { SQUAT_HISTORY } from "@/website/data/pro";
import Swap from "@/website/pro/Swap";

const WIDTH = 560;
const HEIGHT = 170;
const { points, freeFrom } = SQUAT_HISTORY;
const LOW = Math.min(...points.map((p) => p.kg)) - 6;
const HIGH = Math.max(...points.map((p) => p.kg)) + 1.5;

const x = (i: number) => (i / (points.length - 1)) * WIDTH;
const y = (kg: number) => HEIGHT - ((kg - LOW) / (HIGH - LOW)) * HEIGHT;
/** The first point a free account's charts reach. */
const from = points.findIndex((p) => p.date >= freeFrom);
/** How much of the drawing's width is the older months, in per cent. */
const OLDER = (x(from) / WIDTH) * 100;

function line(start: number, end: number): string {
  return points
    .slice(start, end + 1)
    .map(
      (p, i) =>
        `${i ? "L" : "M"}${x(start + i).toFixed(1)} ${y(p.kg).toFixed(1)}`
    )
    .join("");
}
const under = (start: number, end: number) =>
  `${line(start, end)}V${String(HEIGHT)}H${x(start).toFixed(1)}Z`;

const now = points[points.length - 1].kg;
const gained = (since: number) => now - points[since].kg;

/** A year of one lift. The last 3 months are ink on both; Pro draws the
 *  months before them, from there back to the first session. */
export default function ChartsTile() {
  return (
    <div className="pro-charts">
      <Swap
        free={<Figure gain={`+${String(gained(from))} kg in 3 months`} />}
        pro={
          <Figure
            gain={`+${String(gained(0))} kg since the first session`}
            older
          />
        }
      />
      <div
        className="pro-chart"
        aria-hidden="true"
        style={{ "--older": `${OLDER.toFixed(2)}%` } as CSSProperties}
      >
        <span className="pro-chart-locked">Older months are part of Pro</span>
        {[
          { part: "older", start: 0, end: from },
          { part: "recent", start: from, end: points.length - 1 },
        ].map(({ part, start, end }) => (
          <svg
            key={part}
            data-part={part}
            viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
            preserveAspectRatio="none"
          >
            <path className="pro-chart-under" d={under(start, end)} />
            <path className="pro-chart-line" d={line(start, end)} />
          </svg>
        ))}
      </div>
      <p className="pro-axis" aria-hidden="true">
        <span>Jan</span>
        <span>Apr</span>
        <span>Jul</span>
        <span>Oct</span>
        <span>Dec</span>
      </p>
    </div>
  );
}

function Figure({ gain, older = false }: { gain: string; older?: boolean }) {
  return (
    <p className="pro-figure">
      <b>{now}</b> <span>kg</span> <small>squat</small>{" "}
      <em data-older={older || undefined}>{gain}</em>
    </p>
  );
}
