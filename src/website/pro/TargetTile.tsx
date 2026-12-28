import type { CSSProperties } from "react";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { TARGET_LINE } from "@/website/data/pro";
import { grouped } from "@/website/parts/grouped";
import Swap from "@/website/pro/Swap";

const { weeks } = TARGET_LINE;
const last = weeks[weeks.length - 1];
const LOW = Math.min(...weeks.map((w) => Math.min(w.free, w.pro))) - 75;
const HIGH = Math.max(...weeks.map((w) => w.pro)) + 30;
/** How far up the drawing a target stands, 0 to 1. */
const up = (kcal: number) => (kcal - LOW) / (HIGH - LOW);

/** Ten weeks of the target: a step a week. A step slides to its height and
 *  the riser between two stretches to meet both, so the change from Free's
 *  flat line to Pro's costs no script. */
export default function TargetTile() {
  return (
    <div className="pro-target">
      <Swap
        free={<Figure kcal={last.free} note="a day, from day one" />}
        pro={
          <Figure
            kcal={last.pro}
            note={`a day, by week ${String(last.week)}`}
          />
        }
      />
      <div
        className="pro-steps"
        aria-hidden="true"
        style={{ "--flat": up(weeks[0].free).toFixed(4) } as CSSProperties}
      >
        <span className="pro-steps-first">
          Day one, {grouped(weeks[0].free)}
        </span>
        {weeks.map((w, i) => (
          <i
            key={w.week}
            style={{ "--i": i, "--up": up(w.pro).toFixed(4) } as CSSProperties}
          />
        ))}
        {weeks.slice(1).map((w, i) => (
          <b
            key={w.week}
            style={
              {
                "--i": i + 1,
                "--up": Math.min(up(w.pro), up(weeks[i].pro)).toFixed(4),
                "--rise": Math.abs(up(w.pro) - up(weeks[i].pro)).toFixed(4),
              } as CSSProperties
            }
          />
        ))}
      </div>
      <p className="pro-axis" aria-hidden="true">
        <span>Week 1</span>
        <span>Week 5</span>
        <span>Week {last.week}</span>
      </p>
    </div>
  );
}

function Figure({ kcal, note }: { kcal: number; note: string }) {
  return (
    <p className="pro-figure">
      <b>{grouped(kcal)}</b> <span>{CALORIE_UNIT}</span> <small>{note}</small>
    </p>
  );
}
