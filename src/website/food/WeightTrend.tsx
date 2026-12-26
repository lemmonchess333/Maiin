import { useState, type CSSProperties } from "react";
import { rangeFillPct } from "@/lib/rangeFill";
import { WEIGHT_TREND } from "@/website/data/foodPage";
import { useInBrowser } from "@/website/parts/useInBrowser";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";

const LAST = WEIGHT_TREND.length - 1;
const LOW = 64;
const HIGH = 66;
/** The drawing's own units; it stretches to its box. */
const WIDE = 1000;
const TALL = 300;
const x = (i: number) => 14 + (i / LAST) * (WIDE - 28);
const y = (kg: number) => ((HIGH - kg) / (HIGH - LOW)) * TALL;
const LINE = WEIGHT_TREND.map(
  (day, i) =>
    `${i === 0 ? "M" : "L"}${x(i).toFixed(1)} ${y(day.trend).toFixed(1)}`
).join("");

const dayOf = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return formatShortWeekdayDayMonth(new Date(year, month - 1, day));
};
const kilos = (kg: number) => kg.toFixed(1);

/** Six weeks of mornings and the line through them, a day at a time. */
export default function WeightTrend() {
  const [at, setAt] = useState(LAST);
  const scripted = useInBrowser();
  const day = WEIGHT_TREND[at];
  const says = `${dayOf(day.date)}: ${kilos(day.kg)} kg on the scales, ${kilos(day.trend)} kg on the trend`;
  return (
    <section className="site-white site-section" aria-labelledby="trend-title">
      <div className="site-container">
        <div className="food-head">
          <h2 id="trend-title" className="site-h2">
            Your weight trend, not today’s number
          </h2>
          <p className="site-lede text-muted-foreground">
            A morning on the scales moves with salt, sleep and yesterday’s
            dinner. Tropos draws the line through all of them and reads that.
          </p>
        </div>
        <div className="trend">
          <dl className="trend-read">
            <div>
              <dt>Trend</dt>
              <dd>
                <b className="site-figure">{kilos(day.trend)}</b> kg
              </dd>
            </div>
            <div data-part="scales">
              <dt>{dayOf(day.date)}, on the scales</dt>
              <dd>
                <b className="site-figure">{kilos(day.kg)}</b> kg
              </dd>
            </div>
          </dl>
          <div className="trend-plot">
            <svg
              viewBox={`0 0 ${String(WIDE)} ${String(TALL)}`}
              preserveAspectRatio="none"
              role="img"
              aria-label={`Six weeks of weights between ${kilos(Math.min(...WEIGHT_TREND.map((d) => d.kg)))} and ${kilos(Math.max(...WEIGHT_TREND.map((d) => d.kg)))} kg, and a trend that stays near ${kilos(WEIGHT_TREND[LAST].trend)} kg.`}
            >
              {[HIGH, (HIGH + LOW) / 2, LOW].map((kg) => (
                <line key={kg} x1="0" x2={WIDE} y1={y(kg)} y2={y(kg)} />
              ))}
              <line
                className="trend-now"
                x1={x(at)}
                x2={x(at)}
                y1="0"
                y2={TALL}
              />
              <path d={LINE} />
              {/* A dot is a line of no length with a round end, so the box
                  can stretch without squashing it. */}
              {WEIGHT_TREND.map((d, i) => (
                <line
                  key={d.date}
                  className="trend-dot"
                  data-now={i === at ? "" : undefined}
                  x1={x(i)}
                  x2={x(i)}
                  y1={y(d.kg)}
                  y2={y(d.kg) + 0.01}
                />
              ))}
            </svg>
            <span className="trend-axis" aria-hidden="true">
              <span>{HIGH} kg</span>
              <span>{(HIGH + LOW) / 2} kg</span>
              <span>{LOW} kg</span>
            </span>
            <input
              type="range"
              min={0}
              max={LAST}
              value={at}
              onChange={(event) => setAt(Number(event.target.value))}
              aria-label="A day"
              aria-valuetext={says}
              data-waiting={scripted ? undefined : ""}
              style={
                { "--range-pct": rangeFillPct(at, 0, LAST) } as CSSProperties
              }
            />
          </div>
          <p className="site-small text-muted-foreground">
            An example, holding steady over six weeks. Slide along it to read a
            day.
          </p>
        </div>
      </div>
    </section>
  );
}
