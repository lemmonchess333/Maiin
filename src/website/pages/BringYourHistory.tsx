import GetTheApp from "@/website/blocks/GetTheApp";
import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/bring-your-history: what Tropos reads from other apps’ files. */
export default function BringYourHistory() {
  usePageHead(sitePageHead(sitePage("history")));
  return (
    <SiteLayout>
      <PageOpening
        title="Bring what you’ve already logged"
        lede="Open the file the other app exports, and Tropos adds your runs, lifts, weight and meals. Everything you log in Tropos can be exported too."
      />
      <GetTheApp badge />
    </SiteLayout>
  );
}
