import "./Lifting.css";
// The parts below come with their scripts later; their styles come now.
import "@/website/parts/LiftFigure.css";
import "@/website/parts/MuscleBars.css";
import "@/website/parts/SetLogger.css";
import PlateBar from "@/website/parts/PlateBar";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import { FACTS } from "@/website/data/facts";
import SportOpening from "@/website/lifting/SportOpening";
import SportPhoto from "@/website/parts/SportPhoto";
import later from "@/website/parts/later";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const TheSession = later(
  "the-session",
  () => import("@/website/lifting/TheSession")
);
const Rest = later("the-rest", () => import("@/website/lifting/Rest"));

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
        lede={`Two to six days a week, over ${String(FACTS.drawnOver)} drawn exercises, and your next weights worked out from what you did last time. Choose lifting only in setup, and the week is lifts and rest.`}
        screen={{
          name: "set-log",
          from: 0,
          alt: "A workout in progress, 2 of 12 sets done: the barbell squat, its warm-ups done, and a first set of 8 at 52.5 kg ticked beside last time’s 50 kg for 12.",
        }}
        note="The app, two sets into a session."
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
      <Rest />
      <GetTheApp
        art={<PlateBar perSide={[20, 5]} bar={20} />}
        title="Load the first bar"
        next={{ to: sitePage("running").path, label: "Next: running" }}
        badge
      />
    </SiteLayout>
  );
}
