import type { UserProfile } from "@/lib/auth";

/** RevenueCat's stores for a purchase made on the website (RevenueCat
 *  Billing, Paddle, a Stripe purchase sent to RevenueCat), as
 *  functions/lib/revenueCatEntitlement.js maps them to "stripe". */
const WEB_STORES = ["rc_billing", "paddle", "stripe"];
/** How long after a refused renewal the card is still tried (30 days, and
 *  one for the clock: functions/lib/webSubscription.js). */
const WEB_RETRY_MS = 31 * 86_400_000;

/**
 * Whether a subscription bought on the website can still charge this
 * person's card, which deleting their account does not stop: the app warns
 * them first, and the server tells the owner of one deleted anyway
 * (`storedCanCharge`, functions/lib/webSubscription.js, held to this by
 * websiteSubscription.cross.test.ts).
 *
 * The server's own record of the website's contract comes first: it is
 * there beside an App Store subscription, and while a renewal that was
 * refused or has not arrived can still be taken with Pro off, two cases the
 * entitlement says nothing about. The entitlement answers for the rest: a
 * website store, active, with renewal on. One already cancelled renews no
 * more and a lifetime purchase never did. A legacy Stripe Checkout
 * subscription carries its own id and is cancelled by the deletion itself
 * (functions/lib/accountDeletionRetry.js).
 */
export function websiteCanCharge(
  profile: Partial<UserProfile> | null | undefined,
  nowMs: number
): boolean {
  if (!profile) return false;
  const record = profile.webSubscription;
  if (record?.status === "renewing") return true;
  if (record?.status === "billing" || record?.status === "ended") {
    if (nowMs - Date.parse(String(record.endsAt)) <= WEB_RETRY_MS) return true;
  }
  const revenueCat = profile.revenueCat;
  return (
    profile.subscriptionTier === "pro" &&
    !profile.stripeSubscriptionId &&
    revenueCat?.entitlementActive === true &&
    typeof revenueCat.store === "string" &&
    WEB_STORES.includes(revenueCat.store) &&
    revenueCat.willRenew !== false &&
    revenueCat.period !== null
  );
}
