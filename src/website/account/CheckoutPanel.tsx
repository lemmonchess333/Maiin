import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { formatDayMonthYearLong } from "@/utils/formatters";
import { APP_STORE_URL } from "@/lib/publicLinks";
import { WEB_REFUND_DAYS } from "@/lib/webPlanInformation";
import { isAppleRelayEmail } from "@/lib/appleRelay";
import SiteHeadline from "@/website/blocks/SiteHeadline";
import CoverWord from "@/website/parts/CoverWord";
import AccountButton from "@/website/account/AccountButton";
import SportPhoto from "@/website/parts/SportPhoto";
import BeforeYouPay from "@/website/account/BeforeYouPay";
import PlanSummary from "@/website/account/PlanSummary";
import SignInCard from "@/website/account/SignInCard";
import WhatProAdds from "@/website/account/WhatProAdds";
import YearLine from "@/website/account/YearLine";
import type { AccountControls, AccountView } from "@/website/account/start";
import { dayOf, stateWords } from "@/website/account/stateWords";
import type { CheckoutStateName } from "@/website/account/webCheckoutState";
import { isTodaysYear, yearOfPro } from "@/website/account/yearOfPro";
import { PRICES } from "@/website/copy";

/** Where Apple keeps an App Store subscription. */
const APPLE_SUBSCRIPTIONS = "https://apps.apple.com/account/subscriptions";
export const HEADLINE_ID = "account-headline";

/** States whose headline stands beside the price. */
const PRICED = new Set<CheckoutStateName>(["ready", "leaving"]);

function Support({ children }: { children: ReactNode }) {
  return (
    <p className="account-aside">
      {children}{" "}
      <a href="mailto:support@troposfit.com" className="site-inline-link">
        support@troposfit.com
      </a>
    </p>
  );
}

function Problem({ children }: { children: string | null }) {
  return (
    <div role="status" className="account-said">
      {children && (
        <p className="account-problem">
          <CircleAlert className="size-5" aria-hidden="true" />
          {children}
        </p>
      )}
    </div>
  );
}

function Waiting({ children }: { children: string }) {
  return (
    <p className="account-waiting">
      <span aria-hidden="true" className="account-ring" />
      {children}
    </p>
  );
}

/** The price, the largest thing on the page. */
function Price() {
  return (
    <p className="mt-3 text-xl text-muted-foreground">
      <span className="site-figure text-foreground">{PRICES.yearly}</span> a
      year
    </p>
  );
}

/** What stands under the words: the year being bought and what it adds, or
 *  what a subscriber has. A state that is only waiting has nothing. */
function Beside({
  state,
  page,
  today,
}: {
  state: CheckoutStateName;
  page: "buy" | "account";
  today: Date | null;
}) {
  switch (state) {
    case "ready":
    case "leaving":
      return (
        <div className="account-more">
          {today && <YearLine today={today} className="mb-8" />}
          <WhatProAdds />
        </div>
      );
    case "signedOut":
      return page === "buy" ? (
        <div className="account-more">
          <Price />
          <WhatProAdds className="mt-8" />
        </div>
      ) : null;
    case "hasApple":
    case "hasWeb":
    case "hasOther":
      return (
        <div className="account-more">
          <WhatProAdds title="What you have" />
        </div>
      );
    case "noPlan":
      return (
        <div className="account-more">
          <WhatProAdds title="What Pro adds" />
        </div>
      );
    case "paid":
      return (
        <div className="account-more">
          <SportPhoto
            name="home-rest-laugh"
            alt=""
            sizes="(min-width: 1120px) 592px, (min-width: 768px) 640px, 100vw"
            priority
            className="site-picture account-photo"
          />
        </div>
      );
    default:
      return null;
  }
}

/**
 * One state of `/pro/buy` or `/account`, drawn whole: the headline and what
 * it means on the left, the facts and what to press in the card on the
 * right, one under the other on a phone. The headline is one element
 * through every state, so the page can put a screen reader on it when the
 * state changes (`AccountPage.tsx`).
 */
export default function CheckoutPanel({
  view,
  controls,
  page,
  onSale,
  today,
}: {
  view: AccountView;
  controls: AccountControls;
  page: "buy" | "account";
  onSale: boolean;
  /** Null in the page's own HTML, which names no day. */
  today: Date | null;
}) {
  const { state, busy, problem } = view;
  const { title, lede } = stateWords(state, page, onSale);
  const priced = PRICED.has(state.s);
  const portal = (words: string, quiet = false) => (
    <AccountButton
      look={quiet ? "quiet" : "ink"}
      waiting={busy === "manage"}
      onClick={controls.manage}
    >
      {busy === "manage" ? "Opening your subscription" : words}
    </AccountButton>
  );
  const apple = (words = "Open App Store subscriptions") => (
    <a href={APPLE_SUBSCRIPTIONS} className="site-button w-full">
      {words}
    </a>
  );
  const getTheApp = (
    <a href={APP_STORE_URL} className="site-button w-full">
      Get the app
    </a>
  );
  const again = (
    <AccountButton onClick={controls.retry}>
      {state.s === "error" ? "Try again" : "Check again"}
    </AccountButton>
  );
  const signedInAs = view.email && (
    <div className="account-who">
      <p className="font-bold break-words">
        Signed in{" "}
        {isAppleRelayEmail(view.email)
          ? "with your Apple Account"
          : `as ${view.email}`}
      </p>
      <div className="text-muted-foreground">
        {priced && "Pro turns on for this account."}
        <AccountButton
          look="words"
          className="text-foreground"
          onClick={controls.signOut}
        >
          {priced || state.s === "noPlan" || state.s === "noProfile"
            ? "Use another account"
            : "Sign out"}
        </AccountButton>
      </div>
    </div>
  );

  const card = ((): ReactNode => {
    switch (state.s) {
      case "checking":
        return <Waiting>Checking your account</Waiting>;
      case "confirming":
        return <Waiting>Waiting for the payment to arrive</Waiting>;
      case "ready":
      case "leaving":
        return null;
      case "signedOut":
        return null;
      case "noProfile":
        return getTheApp;
      case "noPlan":
        return onSale ? (
          <>
            <a href="/pro/buy" className="site-button w-full">
              See Pro for a year
            </a>
            <p className="account-aside">
              Sold here in the UK. Anywhere else, Pro is in the iPhone app.
            </p>
          </>
        ) : (
          getTheApp
        );
      case "hasApple":
        return (
          <>
            <PlanSummary
              rows={[
                ["Plan", "Tropos Pro"],
                ["Paid through", "The App Store"],
                state.until
                  ? [state.renews ? "Renews" : "Ends", dayOf(state.until)]
                  : null,
              ]}
            />
            {apple()}
            <p className="account-aside">
              On your iPhone it is in Settings, under your name, then
              Subscriptions.
            </p>
          </>
        );
      case "hasWeb":
        return (
          <>
            <PlanSummary
              rows={[
                [
                  "Plan",
                  state.period === "monthly"
                    ? "Tropos Pro, monthly"
                    : "Tropos Pro, yearly",
                ],
                state.until
                  ? [state.renews ? "Next payment" : "Ends", dayOf(state.until)]
                  : null,
                ["Paid with", "Card, on this website"],
              ]}
            />
            {page === "buy" ? (
              <a href="/account" className="site-button w-full">
                See your subscription
              </a>
            ) : (
              <>
                {portal(
                  state.renews
                    ? "Cancel, change card or get invoices"
                    : "Turn renewal back on"
                )}
                <Problem>{problem}</Problem>
                <p className="account-aside">
                  {state.renews
                    ? "If you cancel, Pro stays on until the day above and you don’t pay again. "
                    : ""}
                  For {WEB_REFUND_DAYS} days after paying, a renewal included,
                  you can{" "}
                  <a
                    href="/pro/information#refund"
                    className="site-inline-link"
                  >
                    cancel for a full refund
                  </a>
                  .
                </p>
              </>
            )}
          </>
        );
      case "hasOther":
        return <Support>If you think something is wrong, write to</Support>;
      case "paid": {
        const until = state.until ? new Date(state.until) : null;
        const fresh = today && until && isTodaysYear(until, today);
        return (
          <>
            <PlanSummary
              rows={[
                fresh ? ["Paid today", PRICES.yearly] : null,
                until ? ["Next payment", dayOf(state.until)] : null,
                fresh
                  ? [
                      "Full refund until",
                      formatDayMonthYearLong(yearOfPro(today).refundUntil),
                    ]
                  : null,
              ]}
            />
            {/* A new page, whose address says nothing of a payment. */}
            <a href="/account" className="site-button account-quiet w-full">
              See your subscription
            </a>
            <p className="account-aside">
              An email with everything you agreed to is on its way
              {view.email && !isAppleRelayEmail(view.email)
                ? ` to ${view.email}`
                : ""}
              .
            </p>
          </>
        );
      }
      case "notSeen":
        return (
          <>
            {again}
            <a
              href="/pro/buy"
              className="site-button account-quiet mt-3 w-full"
            >
              Go back to the plan
            </a>
            <Support>Still nothing after an hour? Write to</Support>
          </>
        );
      case "error":
        return (
          <>
            <Problem>{problem}</Problem>
            {again}
            <Support>If it keeps happening, write to</Support>
          </>
        );
      case "offline":
        return <Waiting>Waiting for a connection</Waiting>;
      case "notOnSale":
        return (
          <>
            {getTheApp}
            <p className="account-aside">
              Bought Pro here before?{" "}
              <a href="/account" className="site-inline-link">
                Your subscription
              </a>{" "}
              has the way to cancel and your invoices.
            </p>
          </>
        );
      case "twoPlans":
        return (
          <>
            <div className="grid gap-3">
              {apple("Stop the App Store one")}
              {portal("Stop the one bought here", true)}
            </div>
            <Problem>{problem}</Problem>
            <Support>
              We’ll refund the second payment made here. Write to
            </Support>
          </>
        );
    }
  })();

  return (
    <div className="site-container account" data-state={state.s}>
      <div className="account-head">
        {state.s === "paid" && (
          <CoverWord word="Pro" tone="ink" as="p" className="account-word" />
        )}
        <SiteHeadline id={HEADLINE_ID} className="site-h1--named">
          {title}
        </SiteHeadline>
        {priced && <Price />}
        {lede && (
          <p className="site-lede mt-4 max-w-[30em] text-muted-foreground">
            {lede}
          </p>
        )}
      </div>
      {priced && signedInAs}
      {/* Another state's card is another card, not this one moved. */}
      <div key={priced ? "terms" : state.s} className="account-main">
        {priced && today ? (
          <BeforeYouPay
            today={today}
            leaving={state.s === "leaving"}
            onPay={controls.pay}
          />
        ) : state.s === "signedOut" ? (
          <SignInCard view={view} controls={controls} />
        ) : (
          <div className="site-card account-card">
            {card}
            {signedInAs}
          </div>
        )}
      </div>
      <Beside state={state.s} page={page} today={today} />
    </div>
  );
}
