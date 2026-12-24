import GetTheApp from "@/website/blocks/GetTheApp";
import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/tools/pace-calculator. */
export default function PaceCalculator() {
  usePageHead(sitePageHead(sitePage("toolPace")));
  return (
    <SiteLayout>
      <PageOpening
        title="Your paces from one race"
        lede="Enter a race you’ve run and see the paces Tropos would plan your running with."
      />
      <GetTheApp badge />
    </SiteLayout>
  );
}
