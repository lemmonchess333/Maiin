import AccountPage from "@/website/account/AccountPage";
import { sitePage } from "@/website/sitePages";
import { sitePageHead, usePageHead } from "@/website/usePageHead";

/** troposfit.com/account: the subscription bought here, how to cancel it,
 *  and where a payment returns to. Only with the owner’s switch, which
 *  stays on when sales stop (`switches.ts`). */
export default function Account() {
  usePageHead(sitePageHead(sitePage("account")));
  return <AccountPage page="account" />;
}
