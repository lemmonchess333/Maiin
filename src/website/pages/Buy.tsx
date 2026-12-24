import PageOpening from "@/website/blocks/PageOpening";
import SiteLayout from "@/website/chrome/SiteLayout";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/pro/buy, only with the owner’s switch. */
export default function Buy() {
  usePageHead(sitePageHead(sitePage("proBuy")));
  return (
    <SiteLayout variant="buying">
      <PageOpening
        title="Get Pro on the web"
        lede="A year of Tropos Pro by card in the UK, for the account you already use in the iPhone app."
      />
    </SiteLayout>
  );
}
