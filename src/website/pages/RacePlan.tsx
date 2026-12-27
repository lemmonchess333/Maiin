import "./RacePlan.css";
// The parts below come with their scripts later; their styles come now.
import "@/website/parts/PlanGrid.css";
import "@/website/running/PlanView.css";
import "@/website/running/RaceChapter.css";
import "@/website/running/RaceDayLine.css";
import "@/website/running/TheTest.css";
import "@/website/running/WeekByWeek.css";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatWeekdayDayMonth } from "@/utils/formatters";
import { FREE_TO_DOWNLOAD } from "@/website/downloadLines";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import { EXAMPLE_LINE, PRICES } from "@/website/copy";
import { PLAN_FACTS } from "@/website/data/planFacts";
import type { PlanKey, SitePlan } from "@/website/data/types";
import PlanSkyline, { SkylineKey } from "@/website/parts/PlanSkyline";
import { RACE_PLAN_COPY } from "@/website/racePlanCopy";
import later from "@/website/parts/later";
import PlansCrumb from "@/website/running/PlansCrumb";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/**
 * One race plan's page, `/race-plans/…`: what people find from a search.
 * The plan is the page's picture: its weeks, then every session of it as a
 * table to press and as words to read, all of it in the page's HTML. Each
 * page brings its own plan, so none loads another's, and only once
 * somebody is reading (`later`).
 */
export default function racePlanPage(
  race: PlanKey,
  load: () => Promise<SitePlan>
) {
  const copy = RACE_PLAN_COPY[race];
  const facts = PLAN_FACTS[race];
  const ThePlan = later("the-plan", async () => {
    const [{ default: PlanView }, plan] = await Promise.all([
      import("@/website/running/PlanView"),
      load(),
    ]);
    return { default: () => <PlanView plan={plan} /> };
  });
  const TheRest = later("the-rest", async () => {
    const [{ default: PlanRest }, plan] = await Promise.all([
      import("@/website/running/PlanRest"),
      load(),
    ]);
    return { default: () => <PlanRest plan={plan} name={copy.name} /> };
  });

  return function RacePlan() {
    usePageHead(sitePageHead(sitePage(copy.page)));
    return (
      <SiteLayout>
        <section className="pt-6 pb-10 md:pt-10 md:pb-14">
          <div className="site-container">
            <PlansCrumb />
            <p className="site-session plan-distance" aria-hidden="true">
              {facts.race}
            </p>
            <SiteHeadline className="plan-title">{copy.title}</SiteHeadline>
            <div className="plan-open">
              <p className="site-lede max-w-[31em] text-muted-foreground">
                {copy.lede}
                {facts.free === "first-week" && (
                  <span className="mt-4 block">
                    <b className="font-semibold text-foreground">
                      The first week of your first longer plan is free.
                    </b>{" "}
                    The rest is part of Pro, {PRICES.yearly} a year or{" "}
                    {PRICES.monthly} a month.
                  </span>
                )}
              </p>
              <figure>
                <PlanSkyline facts={facts} className="plan-open-weeks" />
                <figcaption className="site-small">
                  <span>Week 1</span>
                  <span>
                    Race day,{" "}
                    {formatWeekdayDayMonth(parseLocalDate(facts.raceDate))}
                  </span>
                </figcaption>
                <SkylineKey className="mt-3" />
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
              The {facts.weeks} weeks
            </h2>
            <ThePlan />
            <p className="mt-6 max-w-[46em] text-muted-foreground">
              {EXAMPLE_LINE}
            </p>
          </div>
        </section>

        <TheRest />
        <GetTheApp
          art={<PlanSkyline facts={facts} />}
          title="Start your own week 1"
          line={`Setup asks for your race, its date and the days you can train, and builds the plan back from there. ${FREE_TO_DOWNLOAD}`}
          badge
          next={copy.next}
        />
      </SiteLayout>
    );
  };
}
