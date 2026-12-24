import GetTheApp from "@/website/blocks/GetTheApp";
import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/race-plans: every race plan the site prints, side by side. */
export default function RacePlans() {
  usePageHead(sitePageHead(sitePage("racePlans")));
  return (
    <SiteLayout>
      <PageOpening
        title="See the whole plan before you start"
        lede="These are the plans Tropos makes, week by week, for one runner. Yours starts from your own race date, days and pace."
      />
      <GetTheApp badge />
    </SiteLayout>
  );
}
