import "./Running.css";
// The parts below come with their scripts later; their styles come now.
import "@/website/parts/MeasuredRun.css";
import "@/website/parts/PlanGrid.css";
import "@/website/parts/RouteFlight.css";
import "@/website/parts/VoiceClip.css";
import "@/website/running/GhostRace.css";
import "@/website/running/PaceLadder.css";
import "@/website/running/PlanView.css";
import "@/website/running/RaceChapter.css";
import "@/website/running/RaceDayLine.css";
import "@/website/running/WhatIsFree.css";
import { PLAN_FACTS } from "@/website/data/planFacts";
import PlanSkyline from "@/website/parts/PlanSkyline";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import { shows } from "@/website/claims";
import later from "@/website/parts/later";
import RunHero from "@/website/running/RunHero";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const YourPaces = later(
  "paces-part",
  () => import("@/website/running/YourPaces")
);
const ThePlans = later(
  "plans-part",
  () => import("@/website/running/ThePlans")
);
const AfterTheRun = later(
  "flight-part",
  () => import("@/website/running/AfterTheRun")
);
const GhostRace = later(
  "ghost-part",
  () => import("@/website/running/GhostRace")
);
const RaceDay = later(
  "race-day-part",
  () => import("@/website/running/RaceDay")
);
const YourStreets = later(
  "streets-part",
  () => import("@/website/running/YourStreets")
);
const BeforeYouRun = later(
  "before-part",
  () => import("@/website/running/BeforeYouRun")
);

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

      <YourPaces />
      <ThePlans />
      <AfterTheRun />
      {shows("ghost") && <GhostRace />}
      <RaceDay />
      <YourStreets />

      <BeforeYouRun />
      <GetTheApp
        art={<PlanSkyline facts={PLAN_FACTS["10k"]} />}
        title="Pick the day of your first run"
        next={{ to: sitePage("racePlans").path, label: "See the race plans" }}
      />
    </SiteLayout>
  );
}
