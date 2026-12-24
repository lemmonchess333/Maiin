import "./Help.css";
import SiteLayout from "@/website/chrome/SiteLayout";
import Contact from "@/website/help/Contact";
import HelpAnswers from "@/website/help/HelpAnswers";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/**
 * troposfit.com/help, and `/support` (`focus="contact"`), where how to
 * reach us stands above the answers: the App Store listing's Support
 * address has to say it.
 */
export default function Help({ focus }: { focus?: "contact" }) {
  usePageHead(sitePageHead(sitePage(focus ? "support" : "help")));
  return (
    <SiteLayout>
      {focus ? (
        <HelpAnswers>
          <Contact />
        </HelpAnswers>
      ) : (
        <>
          <HelpAnswers />
          <Contact />
        </>
      )}
    </SiteLayout>
  );
}
