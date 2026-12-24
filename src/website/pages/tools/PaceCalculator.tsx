import "@/website/tools/tools.css";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import PaceTool from "@/website/tools/PaceTool";
import ToolOpening from "@/website/tools/ToolOpening";
import later from "@/website/running/later";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const PaceBelow = later(
  "pace-below",
  () => import("@/website/tools/PaceBelow")
);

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
      <PaceBelow />
    </SiteLayout>
  );
}
