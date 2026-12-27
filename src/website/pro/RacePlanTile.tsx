import type { CSSProperties } from "react";
import type { SessionKind } from "@/website/data/types";
import { DAY_SHORT } from "@/website/parts/weekDays";
import { HALF_PLAN, TOLD_WEEK } from "@/website/pro/planShapes";

const KEY: readonly { kind: SessionKind; name: string }[] = [
  { kind: "lift", name: "Lift" },
  { kind: "easy", name: "Easy run" },
  { kind: "hard", name: "Faster run" },
  { kind: "long", name: "Long run" },
  { kind: "race", name: "Race day" },
];

/** The half marathon plan whole, a row a week. On Free the weeks after
 *  the first are outlines, but for race day, which stays free
 *  (`racePlanAccess.ts`). */
export default function RacePlanTile() {
  return (
    <div className="pro-race">
      <p className="sr-only">
        The example runner’s half marathon plan: {HALF_PLAN.weeks.length} weeks,
        with {HALF_PLAN.runsAWeek} runs and {HALF_PLAN.liftsAWeek} lifts a week.
      </p>
      <div className="pro-race-grid" aria-hidden="true">
        <ul className="pro-race-days">
          {TOLD_WEEK.map((day) => (
            <li key={day.key}>{DAY_SHORT[day.key].charAt(0)}</li>
          ))}
        </ul>
        {HALF_PLAN.weeks.map((week, w) => (
          <ul key={w} style={{ "--i": w } as CSSProperties}>
            {week.split(" ").map((kind, day) => (
              <li key={day} data-kind={kind} />
            ))}
            <li className="pro-race-week">{w + 1}</li>
          </ul>
        ))}
      </div>
      <ul className="pro-key" aria-hidden="true">
        {KEY.map(({ kind, name }) => (
          <li key={kind}>
            <i data-kind={kind} />
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}
