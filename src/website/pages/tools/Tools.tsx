import GetTheApp from "@/website/blocks/GetTheApp";
import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/tools: the four calculators. */
export default function Tools() {
  usePageHead(sitePageHead(sitePage("tools")));
  return (
    <SiteLayout>
      <PageOpening
        title="The sums Tropos does, free to use"
        lede="Four calculators that use the same sums as the app. Nothing you type is sent anywhere."
      />
      <GetTheApp badge />
    </SiteLayout>
  );
}
