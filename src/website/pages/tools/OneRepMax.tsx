import GetTheApp from "@/website/blocks/GetTheApp";
import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/tools/one-rep-max. */
export default function OneRepMax() {
  usePageHead(sitePageHead(sitePage("toolMax")));
  return (
    <SiteLayout>
      <PageOpening
        title="Your one-rep max, as a range"
        lede="One set tells you roughly what you could lift once. The more reps it had, the wider the range."
      />
      <GetTheApp badge />
    </SiteLayout>
  );
}
