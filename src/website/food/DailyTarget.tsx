import type { CSSProperties } from "react";
import { CALORIE_UNIT } from "@/utils/formatNutrition";
import { FOOD_TARGET } from "@/website/home/facts";
import { grouped } from "@/website/parts/grouped";

/** Kcal in a gram of each (4, 4 and 9), so a bar is a share of the day. */
const MACROS = [
  { key: "protein", name: "Protein", perGram: 4 },
  { key: "carbs", name: "Carbs", perGram: 4 },
  { key: "fat", name: "Fat", perGram: 9 },
] as const;

/** One day's target, laid on the opening photograph. */
export default function DailyTarget() {
  return (
    <div className="site-card daily-target">
      <p className="text-muted-foreground">A daily target</p>
      <p className="daily-target-kcal">
        <b className="site-figure">{grouped(FOOD_TARGET.kcal)}</b>{" "}
        {CALORIE_UNIT}
      </p>
      <span className="daily-target-bar" aria-hidden="true">
        {MACROS.map(({ key, perGram }) => (
          <i
            key={key}
            data-macro={key}
            style={{ "--share": FOOD_TARGET[key] * perGram } as CSSProperties}
          />
        ))}
      </span>
      <ul>
        {MACROS.map(({ key, name }) => (
          <li key={key} data-macro={key}>
            {name} <b>{FOOD_TARGET[key]}g</b>
          </li>
        ))}
      </ul>
      <p className="site-small mt-3 text-muted-foreground">An example.</p>
    </div>
  );
}
