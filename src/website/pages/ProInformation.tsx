import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/pro/information, only with the owner’s switch. */
export default function ProInformation() {
  usePageHead(sitePageHead(sitePage("proInfo")));
  return (
    <SiteLayout>
      <PageOpening
        title="Buying Tropos Pro on this website"
        lede="What you pay, when it renews, how to cancel and who sells it, before you pay by card."
      />
    </SiteLayout>
  );
}
