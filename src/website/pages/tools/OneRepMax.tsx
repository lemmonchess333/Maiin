import "@/website/tools/tools.css";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import MaxTool from "@/website/tools/MaxTool";
import ToolOpening from "@/website/tools/ToolOpening";
import later from "@/website/running/later";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

const MaxBelow = later("max-below", () => import("@/website/tools/MaxBelow"));

/** troposfit.com/tools/one-rep-max. */
export default function OneRepMax() {
  usePageHead(sitePageHead(sitePage("toolMax")));
  return (
    <SiteLayout>
      <ToolOpening title="Your one-rep max, as a range">
        One set tells you roughly what you could lift once. The more reps it
        had, the less it can say, so the range widens and then stops.
      </ToolOpening>
      <MaxTool />
      <MaxBelow />
    </SiteLayout>
  );
}
