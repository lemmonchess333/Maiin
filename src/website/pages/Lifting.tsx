import "./Lifting.css";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import { FACTS } from "@/website/data/facts";
import Circuits from "@/website/lifting/Circuits";
import ComesUp from "@/website/lifting/ComesUp";
import FormGuide from "@/website/lifting/FormGuide";
import MuscleWeek from "@/website/lifting/MuscleWeek";
import SportOpening from "@/website/lifting/SportOpening";
import TheBar from "@/website/lifting/TheBar";
import TheSession from "@/website/lifting/TheSession";
import YourWay from "@/website/lifting/YourWay";
import SportPhoto from "@/website/parts/SportPhoto";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/**
 * troposfit.com/lifting: a session to log, a bar to load, what the week did
 * for each muscle, and what happens when a day goes wrong. Every figure is
 * the app's own (`data/`, `lifting/figures.ts`).
 */
export default function Lifting() {
  usePageHead(sitePageHead(sitePage("lifting")));
  return (
    <SiteLayout>
      <SportOpening
        word="Lifting"
        tone="lift"
        title="A lifting plan that remembers your last set"
        lede={`Two to six days a week, over ${String(FACTS.drawnOver)} drawn exercises, and your next weights worked out from what you did last time.`}
        picture={
          <SportPhoto
            name="home-legs-back-squat"
            alt="A woman under a loaded barbell."
            sizes="(min-width: 1200px) 696px, (min-width: 768px) 48vw, 100vw"
            focus="50% 26%"
            priority
          />
        }
      />
      <TheSession />
      <TheBar />
      <MuscleWeek />
      <ComesUp />
      <FormGuide />
      <Circuits />
      <YourWay />
      <GetTheApp
        next={{ to: sitePage("running").path, label: "Next: running" }}
        badge
      />
    </SiteLayout>
  );
}
