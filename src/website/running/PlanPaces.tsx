import { ArrowRight } from "lucide-react";
import { formatClock } from "@/utils/formatters";
import SiteLink from "@/website/chrome/SiteLink";
import { EXAMPLE } from "@/website/data/example";
import { PACES, PACES_START } from "@/website/data/paces";
import type { PlanKey } from "@/website/data/types";
import PaceLadder from "@/website/running/PaceLadder";
import { sitePage } from "@/website/sitePages";

const RACE: Record<PlanKey, string> = {
  "5k": "5K",
  "10k": "10K",
  half: "half marathon",
  marathon: "marathon",
};

/** The four paces this plan is run at, all from one race. */
export default function PlanPaces({ race }: { race: PlanKey }) {
  const paces = PACES[PACES_START];
  return (
    <section aria-labelledby="paces-title" className="site-section pb-0!">
      <div className="site-container">
        <div className="grid gap-x-12 gap-y-4 lg:grid-cols-2 lg:items-end">
          <h2 id="paces-title" className="site-h2">
            The paces
          </h2>
          <p className="site-lede max-w-[31em] text-muted-foreground">
            All four come from one 10K in {EXAMPLE.tenK}.{" "}
            {race === "10k"
              ? "Yours come from a run you’ve already done."
              : `It predicts a ${RACE[race]} in ${formatClock(paces.predicted[race])}. A prediction, not a promise.`}
          </p>
        </div>
        <div className="site-card mt-7 px-4 pb-3 md:mt-10 md:px-9 md:pb-5">
          <PaceLadder paces={paces} />
        </div>
        <SiteLink to={sitePage("toolPace").path} className="site-link mt-4">
          Work out your own paces
          <ArrowRight className="size-[18px]" aria-hidden="true" />
        </SiteLink>
      </div>
    </section>
  );
}
