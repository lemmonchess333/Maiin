import "./PlanSkyline.css";
import type { CSSProperties } from "react";
import { clsx } from "clsx";
import type { SitePlanFacts } from "@/website/data/types";
import { inWords } from "@/website/home/facts";
import { longestWeek } from "@/website/parts/longestWeek";

/** What a week holds, from the ground up, as `SitePlanFacts.minutes` lists
 *  it. */
const HELD = ["lift", "easy", "hard", "race"] as const;

/**
 * A plan's weeks side by side, each as tall as its training is long: the
 * lifts, the easy running, the faster and long runs, and race day. The
 * words beside it say the same, so it is one picture to a screen reader.
 */
export default function PlanSkyline({
  facts,
  max = longestWeek(facts),
  className,
}: {
  facts: SitePlanFacts;
  /** The week, in minutes, that fills the height. */
  max?: number;
  className?: string;
}) {
  return (
    <div
      className={clsx("plan-skyline", className)}
      role="img"
      aria-label={`The training in each of ${String(facts.weeks)} weeks, ${inWords(facts.liftsAWeek)} lifts in most of them. The running comes to ${facts.km.join(", ")} km. The last week holds the race.`}
    >
      {facts.minutes.map((week, i) => (
        <span key={i}>
          {HELD.map(
            (kind, k) =>
              week[k] > 0 && (
                <i
                  key={kind}
                  data-kind={kind}
                  style={
                    { "--long": (week[k] / max).toFixed(4) } as CSSProperties
                  }
                />
              )
          )}
        </span>
      ))}
    </div>
  );
}

/** What the colours are, in one line where there is room. */
export function SkylineKey({ className }: { className?: string }) {
  return (
    <ul className={clsx("skyline-key", className)}>
      {(
        [
          ["lift", "Lifts"],
          ["easy", "Easy runs"],
          ["hard", "Faster and long runs"],
          ["race", "Race day"],
        ] as const
      ).map(([kind, name]) => (
        <li key={kind}>
          <i data-kind={kind} aria-hidden="true" />
          {name}
        </li>
      ))}
    </ul>
  );
}
