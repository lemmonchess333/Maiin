import type { ReactNode } from "react";
import { ChartLine } from "lucide-react";
import {
  PRO_JOB_LINES,
  type ProJob,
} from "@/components/paywall/proIncludesCopy";
import {
  BodyWeightIcon,
  CarbsIcon,
  FoodIcon,
  RaceIcon,
  RestIcon,
} from "@/components/icons/TroposIcons";

/** Each line's mark, in the colour of what it is part of: food, a run, a
 *  lift's long view. Sleep is no sport's, so it is ink. */
const ICONS: Record<ProJob, ReactNode> = {
  ai_meals: <FoodIcon filled className="text-nutrition-strong" />,
  adaptive_target: <BodyWeightIcon filled className="text-nutrition-strong" />,
  race_plan: <RaceIcon filled className="text-running-strong" />,
  training_macros: <CarbsIcon filled className="text-nutrition-strong" />,
  long_charts: (
    <ChartLine
      strokeWidth={2.5}
      className="text-lifting-strong"
      aria-hidden="true"
    />
  ),
  readiness: <RestIcon filled />,
};

/** What Pro includes, in the app's own six lines (`PRO_JOB_LINES`). */
export default function WhatProAdds({
  title = "What it adds",
  className,
}: {
  title?: string;
  className?: string;
}) {
  return (
    <section className={className} aria-labelledby="what-pro-adds">
      <h2 id="what-pro-adds" className="text-xl font-bold">
        {title}
      </h2>
      <ul className="mt-3 grid gap-2.5">
        {(Object.keys(PRO_JOB_LINES) as ProJob[]).map((job) => (
          <li key={job} className="grid grid-cols-[20px_1fr] gap-3 text-base">
            <span className="pt-0.5 [&>svg]:size-5">{ICONS[job]}</span>
            {PRO_JOB_LINES[job]}
          </li>
        ))}
      </ul>
    </section>
  );
}
