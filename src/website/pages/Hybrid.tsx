import GetTheApp from "@/website/blocks/GetTheApp";
import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/hybrid: lifting and running on one plan. */
export default function Hybrid() {
  usePageHead(sitePageHead(sitePage("hybrid")));
  return (
    <SiteLayout>
      <PageOpening
        title="Lift and run on the same week"
        lede="Most plans treat the other sport as rest-day filler. Tropos plans both, on the days you choose."
      />
      <GetTheApp
        badge
        next={{ to: "/race-plans/10k", label: "See the 10K plan" }}
      />
    </SiteLayout>
  );
}
