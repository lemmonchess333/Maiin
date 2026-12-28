import "./RacePlans.css";
import "@/website/home/SampleWeek.css";
import later from "@/website/parts/later";
import { ArrowRight } from "lucide-react";
import type { CSSProperties } from "react";
import { FREE_TO_DOWNLOAD } from "@/website/downloadLines";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import SiteLayout from "@/website/chrome/SiteLayout";
import SiteLink from "@/website/chrome/SiteLink";
import { PLAN_FACTS } from "@/website/data/planFacts";
import { RACES } from "@/website/data/races";
import { STARTER } from "@/website/data/starter";
import type { PlanKey } from "@/website/data/types";
import { capital, inWords } from "@/website/home/facts";
import { longestWeek } from "@/website/parts/longestWeek";
import PlanSkyline, { SkylineKey } from "@/website/parts/PlanSkyline";
import TwoTone from "@/website/parts/TwoTone";
import { StageBar } from "@/website/running/StarterStages";
import WhatIsFree from "@/website/running/WhatIsFree";
import { sitePage, type SitePageKey } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const SampleWeek = later(
  "try-a-plan",
  () => import("@/website/home/SampleWeek")
);

const PLANS: readonly { key: PlanKey; page: SitePageKey }[] = [
  { key: "5k", page: "plan5k" },
  { key: "10k", page: "plan10k" },
  { key: "half", page: "planHalf" },
  { key: "marathon", page: "planMarathon" },
];

/** Every plan's weeks are drawn against the longest week of them all. */
const LONGEST = Math.max(
  ...PLANS.map(({ key }) => longestWeek(PLAN_FACTS[key]))
);

const DISTANCES = [
  ["5k", "5K"],
  ["10k", "10K"],
  ["half", "Half marathon"],
  ["marathon", "Marathon"],
  ["ultra", "Ultra"],
] as const;
const MOST = Math.max(...Object.values(RACES.byDistance));

/** troposfit.com/race-plans: every race plan the site prints, side by side
 *  and to one scale. */
export default function RacePlans() {
  usePageHead(sitePageHead(sitePage("racePlans")));
  return (
    <SiteLayout>
      <section className="pt-10 pb-(--site-gap) md:pt-16">
        <div className="site-container">
          <SiteHeadline className="max-w-[11em]">
            See the whole plan before you start
          </SiteHeadline>
          <p className="site-lede mt-5 max-w-[36em] text-muted-foreground md:mt-7">
            These are the plans Tropos makes, week by week, for one runner.
            Yours starts from your own race date, days and pace.
          </p>
          <ul className="plan-cards">
            <li className="plan-card-wide">
              <SiteLink
                to={sitePage("first5k").path}
                className="site-card plan-card"
              >
                <div className="plan-card-head">
                  <h2 className="site-session">First 5K</h2>
                  <p>Free</p>
                </div>
                <div className="plan-card-stages">
                  {STARTER.stages.map((stage) => (
                    <StageBar key={stage.stage} stage={stage} />
                  ))}
                </div>
                <p className="plan-card-facts">
                  <b>{capital(inWords(STARTER.stages.length))} stages.</b> From
                  one-minute runs with walks to 30 minutes without a break.
                  <ArrowRight className="size-[20px]" aria-hidden="true" />
                </p>
              </SiteLink>
            </li>
            {PLANS.map(({ key, page }) => {
              const facts = PLAN_FACTS[key];
              return (
                <li key={key}>
                  <SiteLink
                    to={sitePage(page).path}
                    className="site-card plan-card"
                  >
                    <div className="plan-card-head">
                      <h2 className="site-session">{facts.race}</h2>
                      <p>
                        {facts.free === "whole" ? "Free" : "First week free"}
                      </p>
                    </div>
                    <PlanSkyline facts={facts} max={LONGEST} />
                    <p className="plan-card-facts">
                      <b>{facts.weeks} weeks.</b>{" "}
                      {capital(inWords(facts.runsAWeek))} runs and{" "}
                      {inWords(facts.liftsAWeek)} lifts a week, the longest run{" "}
                      {facts.longestKm} km.
                      <ArrowRight className="size-[20px]" aria-hidden="true" />
                    </p>
                  </SiteLink>
                </li>
              );
            })}
          </ul>{" "}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-x-10 gap-y-3">
            <SkylineKey />
            <p className="site-small text-muted-foreground">
              A column is a week, by its minutes, on one scale for all four.
            </p>
          </div>
          <TwoTone
            size="big"
            lead="Further than a marathon?"
            className="mt-10 max-w-[24em] md:mt-14"
          >
            Plans for 50K, 50 miles and 100K are part of Pro. The first week of
            your first longer plan is free.
          </TwoTone>
        </div>
      </section>

      <SampleWeek extended />

      <section
        aria-labelledby="races-title"
        className="dark site-dark site-section"
      >
        <div className="site-container race-list">
          <div>
            <h2 id="races-title" className="site-h2">
              Pick the race itself
            </h2>
            <p className="site-lede mt-5 max-w-[24em] text-muted-foreground">
              {RACES.count} races in {RACES.countries} countries, and the plan
              is built back from the date of the one you choose. Or enter a race
              of your own.
            </p>
          </div>
          <dl>
            {DISTANCES.map(([key, name]) => (
              <div key={key}>
                <dt>{name}</dt>
                <dd>
                  <i
                    aria-hidden="true"
                    style={
                      {
                        "--share": (RACES.byDistance[key] / MOST).toFixed(3),
                      } as CSSProperties
                    }
                  />
                  {RACES.byDistance[key]}
                </dd>
              </div>
            ))}
          </dl>
          <p className="race-countries">{RACES.countryNames.join(", ")}.</p>
        </div>
      </section>

      <section className="site-section">
        <div className="site-container">
          <WhatIsFree />
        </div>
      </section>
      <GetTheApp
        title="Pick a race and its date"
        line={`The plan is built back from the day. ${FREE_TO_DOWNLOAD}`}
        badge
      />
    </SiteLayout>
  );
}
