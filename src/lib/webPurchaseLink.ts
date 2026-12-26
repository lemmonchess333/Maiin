/**
 * The address of the website's hosted checkout: RevenueCat's Web Purchase
 * Link, opened for one signed-in account (docs/iap/revenuecat-setup.md,
 * Part W). Plain functions with no SDK behind them, so troposfit.com's own
 * checkout page builds the same link as the web app
 * (`purchaseProvider.ts`) without carrying Capacitor or Firebase.
 */
import { isAppleRelayEmail } from "@/lib/appleRelay";
import type { PlanId } from "@/lib/proPlans";

/** The packages of the offering the Web Purchase Link sells, by RevenueCat's
 *  standard identifiers (docs/iap/revenuecat-setup.md, the web part). */
export const WEB_PACKAGE_IDS: Record<PlanId, string> = {
  monthly: "$rc_monthly",
  yearly: "$rc_annual",
};

/** The production token of the website's RevenueCat Web Purchase Link, or
 *  empty in a build without one, which then shows no price and no buy
 *  button. Read when asked, so a test can set it. */
export function webPurchaseToken(): string {
  return (import.meta.env.VITE_REVENUECAT_WEB_PURCHASE_TOKEN ?? "").trim();
}

/** Whether `token` is the link's token alone. The dashboard's Share button
 *  copies the whole address, and that pasted as the token would open a
 *  page that does not exist. */
export function isWebPurchaseToken(token: string): boolean {
  return /^[\w-]{6,80}$/.test(token);
}

/**
 * The hosted checkout for `plan`, as the signed-in person: RevenueCat's
 * Web Purchase Link with their uid as the App User ID (ADR-0006: App User
 * ID === uid), so the purchase grants Pro to this account on every
 * platform. Where it returns after paying is set on the link itself
 * (`/account?checkout=success`), and RevenueCat's own "Purchase complete"
 * step is skipped: the page it returns to says what the server says.
 *
 * The email is filled in for them, and RevenueCat then lets nobody change
 * it: the receipts go there, and so does the way into the portal where the
 * subscription is cancelled. So it is left out, and the buyer types one,
 * for an Apple Hide My Email address, which RevenueCat's receipts may not
 * reach, and for an address nobody has verified, which may be a stranger's
 * by one mistyped letter. `verifiedEmail` is "" for the second.
 */
export function webPurchaseUrl(
  plan: PlanId,
  uid: string,
  verifiedEmail: string,
  token: string = webPurchaseToken()
): string {
  const params = new URLSearchParams({ package_id: WEB_PACKAGE_IDS[plan] });
  if (verifiedEmail && !isAppleRelayEmail(verifiedEmail))
    params.set("email", verifiedEmail);
  params.set("skip_purchase_success", "true");
  return `https://pay.rev.cat/${encodeURIComponent(token)}/${encodeURIComponent(uid)}?${params}`;
}
