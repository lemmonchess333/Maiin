import "./Running.css";
import { Suspense } from "react";
import { Link } from "react-router-dom";
import { lazyRetry } from "@/lib/lazyRetry";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import { shows } from "@/website/claims";
import { PRICES } from "@/website/copy";
import { RACES } from "@/website/data/races";
import Questions, { type Question } from "@/website/parts/Questions";
import AfterTheRun from "@/website/running/AfterTheRun";
import PaceFinder from "@/website/running/PaceFinder";
import RaceDay from "@/website/running/RaceDay";
import RunHero from "@/website/running/RunHero";
import ThePlans from "@/website/running/ThePlans";
import WhatIsFree from "@/website/running/WhatIsFree";
import YourStreets from "@/website/running/YourStreets";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const GhostRace = lazyRetry(() => import("@/website/running/GhostRace"));

const QUESTIONS: readonly Question[] = [
  {
    id: "free-plans",
    q: "Which plans are free?",
    a: `5K and 10K plans are free to race day. A half marathon, marathon or ultra plan is free for its first week, and the rest is part of Pro at ${PRICES.monthly} a month or ${PRICES.yearly} a year.`,
  },
  {
    id: "first-run",
    q: "I’ve never run before. Where do I start?",
    a: (
      <>
        With the{" "}
        <Link to={sitePage("first5k").path} className="site-inline-link">
          first 5K plan
        </Link>
        . It starts at one-minute runs with walking between.
      </>
    ),
  },
  {
    id: "without-lifting",
    q: "Can I run without lifting?",
    a: "Yes. Choose running only in setup, and the week is runs and rest.",
  },
  {
    id: "missed-run",
    q: "What if I miss a run?",
    a: "Runs keep their dates, so a missed one stays missed and the week carries on. You can ask Tropos to make this week easier, and race day doesn’t move.",
  },
  {
    id: "watch",
    q: "Do I need a watch?",
    a: "No. Tropos records runs with your iPhone’s GPS.",
  },
];

/**
 * troposfit.com/running: four races on one road, one time that sets every
 * pace, the whole of a plan, and the day itself. Every figure is the app's
 * own (`data/`), for the one runner the site follows.
 */
export default function Running() {
  usePageHead(sitePageHead(sitePage("running")));
  return (
    <SiteLayout ground="photo">
      <RunHero />

      <section
        id="paces"
        aria-labelledby="paces-title"
        className="site-section"
      >
        <div className="site-container">
          <div className="mb-7 grid gap-x-12 gap-y-4 md:mb-10 lg:grid-cols-2 lg:items-end">
            <h2 id="paces-title" className="site-h2">
              One time sets every pace
            </h2>
            <p className="site-lede max-w-[31em] text-muted-foreground">
              Slide to your own. After a faster race or time trial, Tropos
              offers you new paces.
            </p>
          </div>
          <PaceFinder />
          <p className="mt-5 max-w-[44em] text-muted-foreground">
            A prediction, not a promise. The marathon one is the weakest guess
            from a 10K.
          </p>
        </div>
      </section>

      <ThePlans />
      <AfterTheRun />
      {shows("ghost") && (
        <Suspense>
          <GhostRace />
        </Suspense>
      )}
      <RaceDay />
      <YourStreets />

      <section className="site-white site-section">
        <div className="site-container">
          <p className="run-rest">
            <b>Treadmill runs.</b> <b>Your own intervals</b>, called as you go.{" "}
            <b>Shoes</b>, with the kilometres on each pair. <b>Routes</b> drawn
            before you leave.{" "}
            <b>
              {RACES.count} races in {RACES.countries} countries
            </b>{" "}
            to aim for, and <b>a calendar file</b> of the week.
          </p>
          <WhatIsFree className="mt-(--site-gap)" />
        </div>
      </section>

      <Questions title="Before you run" items={QUESTIONS} />
      <GetTheApp
        next={{ to: sitePage("racePlans").path, label: "See the race plans" }}
      />
    </SiteLayout>
  );
}
