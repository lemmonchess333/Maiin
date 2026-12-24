import "./PlanSkyline.css";
import type { CSSProperties } from "react";
import { clsx } from "clsx";
import type { SitePlanFacts } from "@/website/data/types";
import { RACE_KM } from "@/website/running/sessionWords";

/**
 * A plan's weeks side by side, each as tall as its running is long, with
 * the long run at its foot and the race in ink. `max` sets several plans to
 * one scale. The figures under it are in words beside it, so it is one
 * picture to a screen reader.
 */
export default function PlanSkyline({
  facts,
  max = Math.max(...facts.km),
  className,
}: {
  facts: SitePlanFacts;
  /** The week, in km, that fills the height. */
  max?: number;
  className?: string;
}) {
  const share = (km: number) => (km / max).toFixed(3);
  return (
    <div
      className={clsx("plan-skyline", className)}
      role="img"
      aria-label={`The running in each of ${String(facts.weeks)} weeks: ${facts.km.join(", ")} km. The last holds the race.`}
    >
      {facts.km.map((km, i) => {
        const race = i === facts.weeks - 1;
        const foot = race ? Math.min(km, RACE_KM[facts.key]) : facts.longKm[i];
        return (
          <span
            key={i}
            data-race={race ? "" : undefined}
            style={
              {
                "--km": share(km - foot),
                "--foot": share(foot),
              } as CSSProperties
            }
          >
            <i />
            <b />
          </span>
        );
      })}
    </div>
  );
}
