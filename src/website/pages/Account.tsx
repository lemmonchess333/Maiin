import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/account, only with the owner’s switch. */
export default function Account() {
  usePageHead(sitePageHead(sitePage("account")));
  return (
    <SiteLayout variant="buying">
      <PageOpening
        title="Your Pro"
        lede="The subscription you bought on this website, and how to cancel it."
      />
    </SiteLayout>
  );
}
