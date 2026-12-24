import "@/website/tools/tools.css";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import PlateTool from "@/website/tools/PlateTool";
import ToolOpening from "@/website/tools/ToolOpening";
import later from "@/website/running/later";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const PlateBelow = later(
  "plates-below",
  () => import("@/website/tools/PlateBelow")
);

/** troposfit.com/tools/plate-calculator. */
export default function PlateCalculator() {
  usePageHead(sitePageHead(sitePage("toolPlates")));
  return (
    <SiteLayout>
      <ToolOpening title="What goes on the bar">
        Type the weight and see the plates for each side, or tap plates on and
        read the total.
      </ToolOpening>
      <PlateTool />
      <PlateBelow />
    </SiteLayout>
  );
}
