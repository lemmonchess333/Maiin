/**
 * What each state of `/pro/buy` and `/account` says: its headline and the
 * line under it. The card beside them holds the facts and what to press
 * (`CheckoutPanel.tsx`).
 */
import { formatDayMonthYearLong } from "@/utils/formatters";
import { NO_WEB_TRIAL } from "@/website/copy";
import { BEFORE_RELEASE } from "@/website/switches";
import type { CheckoutState } from "@/website/account/webCheckoutState";

export interface StateWords {
  title: string;
  lede?: string;
}

/** "4 March 2027", or null when the server named no day. */
export function dayOf(iso: string | null): string | null {
  return iso ? formatDayMonthYearLong(new Date(iso)) : null;
}

/** The same day for a headline, which never breaks inside it. */
const unbroken = (day: string) => day.replaceAll(" ", "\u00A0");

export function stateWords(
  state: CheckoutState,
  page: "buy" | "account",
  onSale: boolean
): StateWords {
  switch (state.s) {
    case "checking":
      return { title: page === "buy" ? "Get Pro on the web" : "Your Pro" };
    case "signedOut":
      if (page === "buy")
        return {
          title: "Get Pro on the web",
          lede: `Sign in with the account you use in the Tropos app. Pro turns on there once you have paid. ${NO_WEB_TRIAL}`,
        };
      return {
        title: "Sign in to see your subscription",
        lede: state.returning
          ? "Use the account you paid with, and we’ll check that the payment arrived."
          : "Use the account you use in the Tropos app. Here you can cancel Pro, change your card or get an invoice.",
      };
    case "noProfile":
      return {
        title: "Set up Tropos first",
        lede: "This account has no Tropos profile yet. Set up your plan in the iPhone app, then come back.",
      };
    case "ready":
    case "leaving":
      return { title: "Tropos Pro, yearly" };
    case "noPlan":
      return {
        title: "This account is on the free plan",
        lede: "It has no subscription to manage. If you paid with another account, sign in with that one.",
      };
    case "hasApple": {
      const until = dayOf(state.until);
      if (state.renews && state.trial)
        return {
          title: "You’re in your free days of Pro",
          lede: `They came from the App Store${until ? ` and end on ${until}. Apple takes the first payment then,` : ". Apple takes the first payment when they end,"} unless you cancel at least 24 hours before.`,
        };
      if (state.renews)
        return {
          title: "You already have Pro",
          lede: `It was bought through the App Store${until ? ` and renews on ${until}` : ""}. Paying here as well would charge you twice.`,
        };
      return {
        title: until
          ? `You have Pro until ${unbroken(until)}`
          : "You already have Pro",
        lede: onSale
          ? "You can buy it here once it ends."
          : "It was bought through the App Store and won’t renew.",
      };
    }
    case "hasWeb": {
      const until = dayOf(state.until);
      if (page === "buy")
        return {
          title: "You already have Pro",
          lede: state.renews
            ? "It was bought by card on this website."
            : `It was bought by card on this website${until ? ` and stays on until ${until}` : ""}.`,
        };
      if (state.renews) return { title: "Your Pro" };
      return {
        title: until ? `Pro is on until ${unbroken(until)}` : "Your Pro",
        lede: "It won’t renew.",
      };
    }
    case "unpaid": {
      const pro = state.proOn
        ? "Pro is still on."
        : "Pro is off until it is paid.";
      if (!state.refused)
        return {
          title: "Your renewal hasn’t arrived yet",
          lede: "Your year has ended and the next payment is on its way. It can take a few minutes, and Pro stays yours when it lands. Don’t pay again.",
        };
      if (state.by === "app_store")
        return {
          title: "Apple couldn’t take your last payment",
          lede: `${pro} Apple tries again by itself, so paying here as well could charge you twice.`,
        };
      return {
        title: "Your renewal payment didn’t go through",
        lede: `${pro} The payment is tried again for up to 30 days, so don’t pay again.${state.portal ? " Change the card, or cancel and nothing more is taken." : ""}`,
      };
    }
    case "hasOther":
      return {
        title: "You already have Pro",
        lede: "It wasn’t bought here or through the App Store, so there is nothing to manage on this page.",
      };
    case "confirming":
      return {
        title: "Checking your payment",
        lede: "This takes a few seconds. You can leave this page open.",
      };
    case "paid":
      return {
        title: "Pro is on",
        lede: "Open Tropos on your iPhone. If it was already open, close it and open it again.",
      };
    case "notSeen":
      return {
        title: "We can’t see a payment yet",
        lede: "If you paid, it can take a few minutes to arrive, and Pro turns on by itself. Don’t pay again.",
      };
    case "error":
      return {
        title: "Couldn’t check your subscription",
        lede: state.returning
          ? undefined
          : page === "buy"
            ? "Nothing was charged."
            : "Nothing about it has changed.",
      };
    case "offline":
      return {
        title: "You’re offline",
        lede: "Connect to the internet to continue.",
      };
    case "notOnSale":
      return {
        title: "Pro isn’t on sale here right now",
        lede: BEFORE_RELEASE ? undefined : "You can get it in the iPhone app.",
      };
    case "twoPlans":
      if (state.payment)
        return {
          title: "You have two subscriptions to Pro",
          lede: `One is from the App Store. The renewal payment for the one bought here ${state.payment === "failed" ? "didn’t go through, and it is tried again for up to 30 days" : "hasn’t arrived yet and can still be taken"}. Cancel that one, so you don’t pay twice.`,
        };
      return {
        title: "You’re paying for Pro twice",
        lede: `Once through the App Store and once by card here. Keep the App Store one${state.portal ? ": stop the one bought here, and we’ll refund it" : ""}.`,
      };
  }
}
