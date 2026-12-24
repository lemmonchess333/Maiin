import GetTheApp from "@/website/blocks/GetTheApp";
import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/tools/plate-calculator. */
export default function PlateCalculator() {
  usePageHead(sitePageHead(sitePage("toolPlates")));
  return (
    <SiteLayout>
      <PageOpening
        title="What goes on the bar"
        lede="The plates for each side, in kg or lb, and the warm-up sets on the way to your working weight."
      />
      <GetTheApp badge />
    </SiteLayout>
  );
}
