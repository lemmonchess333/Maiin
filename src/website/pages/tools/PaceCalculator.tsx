import "@/website/tools/tools.css";
import GetTheApp from "@/website/blocks/GetTheApp";
import SiteLayout from "@/website/chrome/SiteLayout";
import TwoTone from "@/website/parts/TwoTone";
import { sitePage } from "@/website/sitePages";
import OtherTools from "@/website/tools/OtherTools";
import PaceTool from "@/website/tools/PaceTool";
import TheSum from "@/website/tools/TheSum";
import ToolOpening from "@/website/tools/ToolOpening";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/tools/pace-calculator. */
export default function PaceCalculator() {
  usePageHead(sitePageHead(sitePage("toolPace")));
  return (
    <SiteLayout>
      <ToolOpening title="Your paces from one race">
        Type a race you’ve run. These are the paces Tropos would plan your
        running with, and what the same fitness predicts at other distances.
      </ToolOpening>
      <PaceTool />
      <TheSum
        title="How the paces are worked out"
        steps={[
          {
            name: "Fitness from one time",
            what: "Your distance and time become one fitness score, VDOT, from Jack Daniels and Jimmy Gilbert’s running formula.",
          },
          {
            name: "Training paces",
            what: "Each kind of run is a share of that score: easy at 62 to 72%, marathon at 81 to 85%, tempo at 86 to 88%, intervals at 97 to 100%.",
          },
          {
            name: "Other distances",
            what: "Pete Riegel’s formula: your time, times the ratio of the two distances to the power of 1.06.",
          },
          {
            name: "What it can’t know",
            what: "Your training. A prediction from a 5K or a 10K assumes you’ve done the long runs, so the marathon is its weakest guess, and it comes with a range. Hills, heat and a bad night aren’t in it either.",
          },
        ]}
      >
        <TwoTone lead="In the app, these paces go into your plan.">
          Each run says what to run it at, and after a faster race or time trial
          Tropos offers you new ones.
        </TwoTone>
      </TheSum>
      <OtherTools here="toolPace" />
      <GetTheApp
        title="Put them in a plan"
        line="Pick a race and a date, and Tropos builds the weeks back from it. The 5K and 10K plans are free to race day."
        next={{ to: "/race-plans", label: "See the race plans" }}
        badge
      />
    </SiteLayout>
  );
}
