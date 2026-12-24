import "./RacePlan.css";
import { ArrowLeft } from "lucide-react";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatWeekdayDayMonth } from "@/utils/formatters";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import SiteLink from "@/website/chrome/SiteLink";
import { EXAMPLE_LINE } from "@/website/copy";
import { EXAMPLE } from "@/website/data/example";
import { PLAN_FACTS } from "@/website/data/planFacts";
import type { SitePlan } from "@/website/data/types";
import Questions from "@/website/parts/Questions";
import PlanSkyline from "@/website/parts/PlanSkyline";
import TwoTone from "@/website/parts/TwoTone";
import { RACE_PLAN_COPY, costOf } from "@/website/racePlanCopy";
import PlanPaces from "@/website/running/PlanPaces";
import PlanRaceDay from "@/website/running/PlanRaceDay";
import PlanView from "@/website/running/PlanView";
import WeekByWeek from "@/website/running/WeekByWeek";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** The way back up, above a plan's headline. */
export function PlansCrumb() {
  return (
    <nav aria-label="Breadcrumb" className="mb-3 md:mb-5">
      <SiteLink to={sitePage("racePlans").path} className="site-link">
        <ArrowLeft className="size-[18px]" aria-hidden="true" />
        Race plans
      </SiteLink>
    </nav>
  );
}

/**
 * One race plan's page, `/race-plans/…`: what people find from a search.
 * The plan is the page's picture: its weeks, then every session of it as a
 * table to press and as words to read, all of it in the page's HTML. Each
 * page brings its own plan, so none loads another's.
 */
export default function RacePlan({ plan }: { plan: SitePlan }) {
  const copy = RACE_PLAN_COPY[plan.key];
  usePageHead(sitePageHead(sitePage(copy.page)));
  const cost = costOf(plan.free);
  return (
    <SiteLayout>
      <section className="pt-6 pb-10 md:pt-10 md:pb-14">
        <div className="site-container">
          <PlansCrumb />
          <SiteHeadline className="plan-title">{copy.title}</SiteHeadline>
          <div className="plan-open">
            <p className="site-lede max-w-[31em] text-muted-foreground">
              {copy.lede}
            </p>
            <figure>
              <PlanSkyline
                facts={PLAN_FACTS[plan.key]}
                className="plan-open-weeks"
              />
              <figcaption className="site-small">
                <span>Week 1</span>
                <span>
                  Race day,{" "}
                  {formatWeekdayDayMonth(parseLocalDate(plan.raceDate))}
                </span>
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="plan-title"
        className="site-section site-section--join"
      >
        <div className="site-container">
          <h2 id="plan-title" className="site-h2 mb-6 md:mb-8">
            The {plan.weeks} weeks
          </h2>
          <PlanView plan={plan} />
          <p className="mt-6 max-w-[46em] text-muted-foreground">
            {EXAMPLE_LINE}
          </p>
        </div>
      </section>

      <WeekByWeek plan={plan} />

      <PlanPaces race={plan.key} />

      <section className="site-section">
        <div className="site-container">
          <h2 className="site-h2">What moves when you use it</h2>
          <div className="plan-moves">
            <TwoTone size="big" lead="Each week is set when it starts,">
              from what you’ve run. The weeks after it are a guide until then.
            </TwoTone>
            <TwoTone size="big" lead="Ill or busy?">
              Adjust that week and the race stays where it is.
            </TwoTone>
            <TwoTone size="big" lead="Got faster?">
              Your paces move with you. They come from your running, not from a
              table for {EXAMPLE.tenK}.
            </TwoTone>
          </div>
        </div>
      </section>

      <PlanRaceDay race={plan.key} name={plan.race} />

      <section className="site-section pb-0!">
        <div className="site-container plan-cost">
          <h2 className="site-h2">What it costs</h2>
          <TwoTone size="big" lead={cost.lead}>
            {cost.rest}
          </TwoTone>
        </div>
      </section>

      <Questions title={`About ${copy.name}`} items={copy.questions} />
      <GetTheApp badge next={copy.next} />
    </SiteLayout>
  );
}
