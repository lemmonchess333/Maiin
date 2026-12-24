import { useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import SiteLink from "@/website/chrome/SiteLink";
import { EXAMPLE_LINE } from "@/website/copy";
import { PLAN_10K } from "@/website/data/plan10k";
import type { PlanKey, SitePlan } from "@/website/data/types";
import { inWords, raceIn } from "@/website/home/facts";
import Segmented from "@/website/parts/Segmented";
import TwoTone from "@/website/parts/TwoTone";
import PlanView from "@/website/running/PlanView";
import { sitePage, type SitePageKey } from "@/website/sitePages";

const RACES = [
  { value: "5k", label: "5K" },
  { value: "10k", label: "10K" },
  { value: "half", label: "Half" },
  { value: "marathon", label: "Marathon" },
] as const satisfies readonly { value: PlanKey; label: string }[];

const PAGES: Record<PlanKey, SitePageKey> = {
  "5k": "plan5k",
  "10k": "plan10k",
  half: "planHalf",
  marathon: "planMarathon",
};

/** The 10K is in the page; the others come on the press that asks. */
const LOAD: Record<PlanKey, () => Promise<SitePlan> | SitePlan> = {
  "5k": () => import("@/website/data/plan5k").then((m) => m.PLAN_5K),
  "10k": () => PLAN_10K,
  half: () => import("@/website/data/planHalf").then((m) => m.PLAN_HALF),
  marathon: () =>
    import("@/website/data/planMarathon").then((m) => m.PLAN_MARATHON),
};

/** Every session of a plan, on the page before the app is. */
export default function ThePlans() {
  const [race, setRace] = useState<PlanKey>("10k");
  const [plan, setPlan] = useState<SitePlan>(PLAN_10K);

  // Another race may be pressed while one is still on its way.
  const wanted = useRef<PlanKey>("10k");

  const choose = async (next: PlanKey) => {
    wanted.current = next;
    setRace(next);
    try {
      const loaded = await LOAD[next]();
      if (wanted.current === next) setPlan(loaded);
    } catch {
      if (wanted.current === next) setRace(plan.key);
    }
  };

  return (
    <section
      id="plans"
      aria-labelledby="plans-title"
      className="site-section site-section--join"
    >
      <div className="site-container">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-x-12 gap-y-5 md:mb-8">
          <h2 id="plans-title" className="site-h2 max-w-[10.5em]">
            See the whole plan before you start
          </h2>
          <Segmented
            label="The race"
            options={RACES}
            value={race}
            onChange={(next) => void choose(next)}
            className="max-md:w-full"
          />
        </div>
        <PlanView key={plan.key} plan={plan} />
        <div className="plans-say">
          <TwoTone
            size="big"
            lead={
              plan.free === "whole"
                ? "Free from the first week to race day."
                : "The first week is free, and the rest is part of Pro."
            }
          >
            {plan.runsAWeek === 4 ? "Four" : "Three"} runs and{" "}
            {inWords(plan.liftsAWeek)} lifts a week. The longest run is{" "}
            {plan.longestKm} km.
          </TwoTone>
          <div>
            <p className="text-muted-foreground">
              {EXAMPLE_LINE} Plans for 50K, 50 miles and 100K are part of Pro.
            </p>
            <SiteLink
              to={sitePage(PAGES[plan.key]).path}
              className="site-link mt-1"
            >
              Read the {raceIn(plan.race)} plan as a page
              <ArrowRight className="size-[18px]" aria-hidden="true" />
            </SiteLink>
          </div>
        </div>
      </div>
    </section>
  );
}
