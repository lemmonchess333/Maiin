import type { ReactNode } from "react";
import { ChartLine, Flag, Moon, Scale, Wheat } from "lucide-react";
import {
  PRO_JOB_LINES,
  type ProJob,
} from "@/components/paywall/proIncludesCopy";
import { FoodTabIcon } from "@/components/icons/TabIcons";

/** Each line's mark, in the colour of what it is part of: food, a run, a
 *  lift's long view. Sleep is no sport's, so it is ink. */
const ICONS: Record<ProJob, ReactNode> = {
  ai_meals: <FoodTabIcon active className="text-nutrition-strong" />,
  adaptive_target: (
    <Scale className="text-nutrition-strong" aria-hidden="true" />
  ),
  race_plan: <Flag className="text-running-strong" aria-hidden="true" />,
  training_macros: (
    <Wheat className="text-nutrition-strong" aria-hidden="true" />
  ),
  long_charts: <ChartLine className="text-lifting-strong" aria-hidden="true" />,
  readiness: <Moon aria-hidden="true" />,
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
