import type { CSSProperties } from "react";
import { CARBS_BY_DAY } from "@/website/data/pro";
import { DAY_NAME, DAY_SHORT } from "@/website/parts/weekDays";
import { TOLD_WEEK } from "@/website/pro/planShapes";
import Swap from "@/website/pro/Swap";

const most = Math.max(...CARBS_BY_DAY.map((day) => day.carbs));

/** The told week's carbs, a bar a day from zero, with the session that
 *  moves them under it. */
export default function CarbsTile() {
  return (
    <ul className="pro-carbs">
      {CARBS_BY_DAY.map((day, i) => {
        const { kind, short } = TOLD_WEEK[i];
        return (
          <li
            key={day.key}
            style={
              {
                "--i": i,
                "--free": (day.freeCarbs / most).toFixed(4),
                "--pro": (day.carbs / most).toFixed(4),
              } as CSSProperties
            }
          >
            <span className="sr-only">
              {DAY_NAME[day.key]}, {short}:{" "}
            </span>
            <Swap
              className="pro-carbs-grams"
              free={`${String(day.freeCarbs)}g`}
              pro={`${String(day.carbs)}g`}
            />
            <span className="pro-carbs-bar" aria-hidden="true">
              <i />
            </span>
            <span className="pro-carbs-day" aria-hidden="true">
              {DAY_SHORT[day.key]}
              <i data-kind={kind} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
