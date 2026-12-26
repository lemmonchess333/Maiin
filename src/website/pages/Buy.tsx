import AccountPage from "@/website/account/AccountPage";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/pro/buy: a year of Pro by card, for an account the app
 *  made. Only with the owner’s switch (`switches.ts`). */
export default function Buy() {
  usePageHead(sitePageHead(sitePage("proBuy")));
  return <AccountPage page="buy" />;
}
