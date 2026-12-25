/**
 * What `/pro/buy` and `/account` show, worked out in one place from what is
 * known: who is signed in, what the server says the account has, whether
 * the browser is online and whether the visitor is back from paying. Every
 * screen of the two pages is one of these states, so a price is never
 * offered to somebody who already pays, and "Pro is on" is never said on
 * the strength of an address (docs/state-machines.md).
 */

/** What `getWebAccount` says about the signed-in person
 *  (functions/lib/webSubscription.js, `webAccountAnswer`). */
export interface WebAccount {
  /** They finished setup in the app. Without it a payment would buy
   *  nothing: the server has no profile to turn Pro on for. */
  hasProfile: boolean;
  tier: "free" | "pro";
  /** Who bills it. `none` with Pro is Pro nobody bills for here: a store
   *  the website does not know, or a gift. */
  source: "none" | "app_store" | "web";
  period?: "yearly" | "monthly";
  willRenew?: boolean;
  /** The day it renews or ends. With `payment`, the day the renewal that
   *  has not been paid was due. */
  expiresAt?: string;
  /** The App Store's free days are still running. */
  trial?: boolean;
  /** The last renewal has not been paid: refused and being tried again, or
   *  not here yet. The card can still be charged, Pro on or not. */
  payment?: "failed" | "due";
  /** RevenueCat has a link that opens the subscription bought here. There
   *  can be none, with Pro on or off. */
  portal?: boolean;
  /** Two subscriptions renew at once, one of them bought here. */
  second?: boolean;
  /** With `second`, the App Store's one. */
  other?: { period?: "yearly" | "monthly"; expiresAt?: string };
}

export type CheckoutState =
  | { s: "checking" }
  | { s: "signedOut"; returning: boolean }
  | { s: "noProfile" }
  /** Signed in and free on `/pro/buy`: the price and its terms. */
  | { s: "ready" }
  /** Signed in and free on `/account`: nothing to manage. */
  | { s: "noPlan" }
  | { s: "hasApple"; renews: boolean; until: string | null; trial: boolean }
  | {
      s: "hasWeb";
      renews: boolean;
      until: string | null;
      period: WebAccount["period"];
      portal: boolean;
    }
  /** A renewal that has not been paid. Never a price beside it: the card
   *  may still be charged for the year they already have. */
  | {
      s: "unpaid";
      by: "web" | "app_store";
      refused: boolean;
      /** From anywhere: an App Store subscription or a gift counts. */
      proOn: boolean;
      portal: boolean;
      due: string | null;
    }
  /** Pro that neither the App Store nor this website bills for. */
  | { s: "hasOther" }
  /** The payment page is opening. */
  | { s: "leaving" }
  /** Back from paying, while the server is asked. */
  | { s: "confirming" }
  | { s: "paid"; until: string | null }
  | { s: "notSeen" }
  | { s: "error"; returning: boolean }
  | { s: "offline" }
  | { s: "notOnSale" }
  /** `payment` is set while the one bought here has a renewal unpaid, and
   *  then there is nothing to refund yet. */
  | {
      s: "twoPlans";
      here: string | null;
      appStore: string | null;
      payment: "failed" | "due" | null;
      portal: boolean;
    };

export type CheckoutStateName = CheckoutState["s"];

/** When the server is asked after a payment, in seconds from the return.
 *  Five answers without it, and the page says it cannot see a payment. */
export const POLL_AT_SECONDS = [0, 3, 8, 15, 30] as const;

export interface CheckoutInputs {
  page: "buy" | "account";
  online: boolean;
  auth: "unknown" | "out" | "in";
  account: WebAccount | "loading" | "failed";
  /** RevenueCat sent them back here (`?checkout=success`). It is not
   *  signed, so it only decides how long the page keeps asking. */
  returned: boolean;
  /** How many times the server has answered since the return. */
  polled: number;
  /** The payment page has been asked for. */
  leaving: boolean;
  /** The owner's switch: `/pro/buy` can take a payment. */
  onSale: boolean;
}

export function checkoutState(i: CheckoutInputs): CheckoutState {
  if (i.page === "buy" && !i.onSale) return { s: "notOnSale" };

  const known = i.auth === "in" && typeof i.account === "object";
  // What was already read stays on screen when the signal goes; anything
  // that still has to ask, or would send them to pay, waits for it.
  if (!i.online) {
    if (!known) return { s: "offline" };
    const kept = accountState(i, i.account as WebAccount);
    return kept.s === "ready" || kept.s === "leaving" || kept.s === "confirming"
      ? { s: "offline" }
      : kept;
  }

  const asking: CheckoutState = i.returned
    ? { s: "confirming" }
    : { s: "checking" };
  if (i.auth === "unknown") return asking;
  if (i.auth === "out") return { s: "signedOut", returning: i.returned };
  if (i.account === "loading") return i.leaving ? { s: "leaving" } : asking;
  if (i.account === "failed") {
    return i.returned && stillAsking(i)
      ? asking
      : { s: "error", returning: i.returned };
  }
  return accountState(i, i.account);
}

const stillAsking = (i: CheckoutInputs) => i.polled < POLL_AT_SECONDS.length;

function accountState(i: CheckoutInputs, account: WebAccount): CheckoutState {
  if (!account.hasProfile) return { s: "noProfile" };
  const pro = account.tier === "pro";
  const until = account.expiresAt ?? null;
  const portal = account.portal === true;
  if (account.second)
    return {
      s: "twoPlans",
      here: account.payment ? null : until,
      appStore: account.other?.expiresAt ?? null,
      payment: account.payment ?? null,
      portal,
    };
  if (account.payment && account.source !== "none")
    return {
      s: "unpaid",
      by: account.source,
      refused: account.payment === "failed",
      proOn: pro,
      portal,
      due: until,
    };
  const renews = account.willRenew !== false;

  if (pro && account.source === "web") {
    return i.returned && renews
      ? { s: "paid", until }
      : { s: "hasWeb", renews, until, period: account.period, portal };
  }
  // Back from paying, and the server does not see it yet. An App Store
  // subscription on the same account is not the payment they made here.
  if (i.returned)
    return stillAsking(i) ? { s: "confirming" } : { s: "notSeen" };
  if (pro) {
    return account.source === "app_store"
      ? { s: "hasApple", renews, until, trial: account.trial === true }
      : { s: "hasOther" };
  }
  if (i.page === "account") return { s: "noPlan" };
  return i.leaving ? { s: "leaving" } : { s: "ready" };
}

/** Whether an address says its visitor is back from paying. */
export function isReturn(search: string): boolean {
  return new URLSearchParams(search).get("checkout") === "success";
}
