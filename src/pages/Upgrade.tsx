/**
 * Upgrade — the Pro offer, in two beats.
 *
 * Shape (after the 2026-09-13 reshape, from the Cal AI / MacroFactor
 * paywall pattern): the first thing on screen is the PRODUCT doing the
 * thing Pro sells, not a price list.
 *
 *   Beat 1 — offer.  The job of Pro's that suits this person best leads
 *   (`proJobs.ts`): its headline, and it drawn from their own numbers
 *   where the app has some (`ProJobLead`), then the rest, a picture and a
 *   line each. Under them what Free keeps, and what it costs (for a
 *   trial-eligible user "7 days free, then £39.99 a year", in bold, with
 *   the monthly figure, the saving and "No payment due today" under it:
 *   App Store Guideline 3.1.2 wants the billed amount at least as
 *   prominent as the trial), one CTA
 *   ("Continue"), and a visible way to keep using Free. Footer carries
 *   Restore (iOS), the renewal terms and the legal links — 3.1.2 wants
 *   those on every purchase surface, and this beat is one.
 *
 *   Beat 2 — plans.  The monthly / yearly picker (`PlanPicker`, shared
 *   with ProModal so the two cannot drift), the honest trial timeline,
 *   the CTA with the price directly beneath it (`RenewalDisclosure`),
 *   Restore, legal.
 *
 * Entry points, read from `?from=`: onboarding's save lands here with
 * `state.next` = Home (FV1; it was the first activity), and "Continue
 * with Free" goes there; the Food page's photo-logging strip sends `from=food`,
 * and its personal-target card `from=personal_target` (Q71); every
 * other caller (Settings, Home's trial strip, the AI-usage section)
 * gets the plain page and "Not now" goes back. The source rides into
 * every paywall event so the funnel can be read per entry.
 *
 * Rules kept from the previous shape:
 *   - Plan cards select; the CTA purchases. No modal opens from here.
 *   - Pricing comes from `proPlans.ts` only (localised on the RC build).
 *   - Checkout state comes from `useProCheckout` — same hook as
 *     ProModal so they can't drift.
 *   - Already-Pro users see Manage; cross-platform Pro users are
 *     routed to the platform of record (Sub1 P2), never re-charged.
 *   - Returning from a Stripe round-trip shows a status banner and
 *     clears `?checkout=...` from the URL.
 */
import { keepHyphens } from "@/utils/formatters";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useSubscription, isCheckoutTrialEligible } from "@/lib/subscription";
import { cn } from "@/lib/utils";
import {
  Check,
  Crown,
  CheckCircle2,
  AlertCircle,
  XCircle,
  ExternalLink,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { haptic } from "@/lib/haptic";
import { goBackOr } from "@/lib/backNavigation";
import {
  DEFAULT_PLAN,
  findPlan,
  getBilledPriceLine,
  getCheckoutCtaLabel,
  getInlinePriceSummary,
  getRenewalTerms,
  perMonthLabel,
  TRIAL_DAYS,
  type PlanId,
} from "@/lib/proPlans";
import {
  canSellInThisBuild,
  isNativeIOS,
  syncAfterWebPurchase,
  manageSubscription,
} from "@/lib/purchaseProvider";
import ProNotOnSale from "@/components/paywall/ProNotOnSale";
import PlanPricesPending from "@/components/paywall/PlanPricesPending";
import { useProCheckout } from "@/hooks/useProCheckout";
import TrialDetails from "@/components/TrialDetails";
import { runningTrial } from "@/lib/subscriptionTrial";
import { storePlanLine } from "@/lib/storeSubscription";
import TrialTimeline from "@/components/TrialTimeline";
import { useProPlanPrices } from "@/hooks/useProPlanPrices";
import {
  offersTrial,
  useStoreTrialEligibility,
} from "@/hooks/useStoreTrialEligibility";
import { useAuth } from "@/lib/auth";
import { takeTrialOfferWebCheckout } from "@/lib/trialOffer";
import { track, type PaywallSource } from "@/lib/paywallAnalytics";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import IconButton from "@/components/ui/IconButton";
import BackButton from "@/components/ui/BackButton";
import { PRESS_BUTTON } from "@/components/ui/buttonClasses";
import StepDetails from "@/components/StepDetails";
import { PaywallLegalLinks } from "@/components/paywall/PaywallLegalLinks";
import PlanPicker from "@/components/paywall/PlanPicker";
import RenewalDisclosure from "@/components/paywall/RenewalDisclosure";
import ProJobLead from "@/components/paywall/ProJobLead";
import ProJobRows from "@/components/paywall/ProJobRows";
import ScanDemo from "@/components/paywall/ScanDemo";
import ProDemoVideo from "@/components/paywall/ProDemoVideo";
import ProIncludes from "@/components/paywall/ProIncludes";
import { FREE_KEEPS } from "@/components/paywall/proIncludesCopy";
import ScoreLead from "@/components/paywall/ScoreLead";
import {
  PRO_JOB_WORDS,
  SCORE_WORDS,
  jobForSource,
} from "@/components/paywall/proJobWords";
import { useProExamples } from "@/hooks/useProExamples";
import { orderProJobs, proLooker } from "@/lib/proJobs";

type Beat = "offer" | "plans";

/** `?from=` → analytics source. Anything unrecognised is the plain page. */
function sourceFromParam(from: string | null): PaywallSource {
  if (from === "onboarding") return "onboarding";
  if (from === "food") return "food_page";
  if (from === "trial_end") return "trial_end";
  if (from === "trial_strip") return "trial_strip";
  if (from === "home_strip") return "home_strip";
  if (from === "history") return "history";
  if (from === "score") return "score";
  if (from === "personal_target") return "personal_target";
  if (from === "race_plan") return "race_plan";
  if (from === "settings") return "settings";
  return "upgrade_page";
}

type CheckoutBanner = {
  kind: "success" | "cancelled" | "error";
  message: string;
};

/** `?checkout=` → the round-trip banner. Null for anything unrecognised. */
function checkoutBanner(status: string | null): CheckoutBanner | null {
  if (status === "success") {
    return {
      kind: "success",
      message: "Payment received. Pro turns on within a few seconds.",
    };
  }
  if (status === "cancelled") {
    return {
      kind: "cancelled",
      message: "Checkout cancelled. No payment was taken.",
    };
  }
  if (status === "error") {
    return {
      kind: "error",
      message: "Checkout didn’t complete — no payment was taken. Try again.",
    };
  }
  return null;
}

/** The year in the month's unit and its saving, under the price it is billed
 *  at. Nothing where neither can be worked out in the store's currency. */
function YearLine({
  prefix = "",
  perMonth,
  saving,
}: {
  prefix?: string;
  perMonth: string | null;
  saving?: string;
}) {
  if (!perMonth) return null;
  return (
    <p className="text-sm text-muted-foreground">
      {prefix}
      {perMonth}
      {saving ? `. ${saving}` : ""}
    </p>
  );
}

export default function Upgrade() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, profile } = useAuth();
  // Sub1a P1 — see ProModal.tsx for the corresponding logic;
  // missing profile defaults to trial-eligible (server is
  // authoritative).
  // One trial per account: the onboarding free week counts, so after it
  // this page shows the price. Client-side hint; the server is
  // authoritative (`checkoutTrial.js`).
  const accountTrialEligible = isCheckoutTrialEligible(profile);
  // The App Store's own answer, on the iPhone: one trial per Apple ID,
  // whichever account is signed in.
  const storeTrialEligibility = useStoreTrialEligibility();
  const { isPro, isInTrial, trialDaysLeft, tier } = useSubscription();
  // A store trial in progress (Sub1, STATUS 2026-10-06): the Pro card says
  // when it ends and offers the phone reminder.
  const storeTrial = runningTrial(profile?.subscriptionTrial, new Date());
  const storePlan = storePlanLine(profile, new Date());
  const planLine = storePlan && (
    <p className="text-sm text-foreground">{storePlan}</p>
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const from = searchParams.get("from");
  const source = sourceFromParam(from);
  const fromOnboarding = source === "onboarding";
  const next = (location.state as { next?: string } | null)?.next ?? null;

  // Sub1 P2 — cross-platform Pro guard. When the user holds an
  // active Pro entitlement that originated on a DIFFERENT platform
  // than the surface they're currently viewing, route them back to
  // the platform of record instead of offering checkout (would
  // double-charge) or the standard Manage button (would open the
  // wrong portal). Apple has no admin-cancellation API for IAP, so
  // for ios_iap-Pro the message is unconditional (the user must
  // self-serve through the App Store sheet).
  const subscriptionSource = profile?.subscriptionSource ?? null;
  const currentPlatform: "stripe" | "ios_iap" = isNativeIOS()
    ? "ios_iap"
    : "stripe";
  const crossPlatformPro =
    isPro && subscriptionSource && subscriptionSource !== currentPlatform
      ? subscriptionSource
      : null;

  const [beat, setBeat] = useState<Beat>("offer");
  const [selectedPlan, setSelectedPlan] = useState<PlanId>(DEFAULT_PLAN);
  const [manageLoading, setManageLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const restoringRef = useRef(false);
  // The App Store's prices on the RC build, and no price until they come;
  // the pound plans on the web (IAP slice 3, #1099; Guideline 3.1.2).
  // Every price on the page is read from these plans, never looked up by
  // id, so it is all in one currency.
  const {
    plans,
    failed: pricesFailed,
    retry: retryPrices,
  } = useProPlanPrices(user?.uid);
  const selected = plans ? findPlan(plans, selectedPlan) : null;
  const withTrial = offersTrial(
    accountTrialEligible,
    storeTrialEligibility,
    selectedPlan
  );

  const { loading, error, notice, startCheckout, sayNotRestored } =
    useProCheckout();

  const platform: "web" | "ios" = isNativeIOS() ? "ios" : "web";

  // Restore purchases is iOS-only (Guideline 3.1.2 parity with ProModal —
  // same handler shape; `restorePurchases()` on web returns an error, so
  // the button below is gated to native rather than rendering a dead link).
  const handleRestore = async () => {
    if (restoringRef.current) return;
    restoringRef.current = true;
    setRestoring(true);
    try {
      track("restore_purchases_clicked", { source, platform });
      const { restorePurchases } = await import("@/lib/purchaseProvider");
      const result = await restorePurchases(user?.uid);
      if (result.success) {
        toast.success("Purchases restored");
      } else {
        sayNotRestored(result);
      }
    } catch {
      toast.error("Couldn’t restore purchases. Try again.");
    } finally {
      restoringRef.current = false;
      setRestoring(false);
    }
  };

  // Paywall view event — once per page load. Trial users count too;
  // they're a meaningful conversion target.
  useEffect(() => {
    track("paywall_viewed", { source, platform });
  }, [source, platform]);

  // A store outage would otherwise read as a paywall nobody tapped.
  useEffect(() => {
    if (pricesFailed) track("paywall_prices_failed", { source, platform });
  }, [pricesFailed, source, platform]);

  // The plans beat prints the prices; without them it would be a header
  // and nothing else, so the page shows the offer, which says why.
  const shownBeat: Beat = plans ? beat : "offer";
  const beatHeadingRef = useRef<HTMLHeadingElement>(null);
  const prevBeatRef = useRef<Beat>(shownBeat);

  useEffect(() => {
    if (prevBeatRef.current === shownBeat) return;
    prevBeatRef.current = shownBeat;
    window.scrollTo(0, 0);
    beatHeadingRef.current?.focus();
  }, [shownBeat]);

  // Checkout round-trip status. The web checkout returns here with
  // ?checkout=success or ?checkout=cancelled. Show a banner, emit
  // the analytics event, and clear the query so a reload doesn't
  // double-fire the banner / toast.
  const checkoutStatus = searchParams.get("checkout");
  const returnedFromCheckoutRef = useRef(Boolean(checkoutStatus));
  useEffect(() => {
    if (!checkoutStatus) return;
    returnedFromCheckoutRef.current = true;
    if (checkoutStatus === "success") {
      track("checkout_success_returned", { source: "upgrade_page", platform });
      // Back from RevenueCat's web checkout: read the new entitlement now
      // rather than wait for the webhook, so Pro is on as the page shows.
      void syncAfterWebPurchase();
    } else if (checkoutStatus === "cancelled") {
      track("checkout_cancelled_returned", {
        source: "upgrade_page",
        platform,
      });
    }
    // A checkout begun from the trial offer that ends setup goes on Home,
    // as every way off that offer does (A6): the banner's words as a toast.
    if (user && takeTrialOfferWebCheckout(user.uid)) {
      const banner = checkoutBanner(checkoutStatus);
      if (banner?.kind === "success") toast.success(banner.message);
      else if (banner) toast(banner.message);
      window.scrollTo(0, 0);
      navigate("/", { replace: true });
      return;
    }
    // Strip the query param after one render so a refresh doesn't
    // re-render the banner. Keep the rest of the search params.
    const params = new URLSearchParams(searchParams);
    params.delete("checkout");
    setSearchParams(params, { replace: true });
    // We intentionally don't depend on `setSearchParams` because
    // its identity changes every render under react-router v7.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutStatus, platform]);

  /** Leave without buying. Onboarding handed us where to go next; a
   *  reload loses that state, so the onboarding entry falls back to
   *  Home rather than to a Back that has nowhere to go. Returning from
   *  external Stripe checkout also goes Home rather than navigate(-1)
   *  back onto checkout.stripe.com. Going forward starts the next screen
   *  at its top: on a small phone this page is scrolled to reach the
   *  button, and the app keeps a page's scroll across a route change,
   *  so Home would open part-way down. */
  const leave = () => {
    haptic("light");
    if (next || fromOnboarding || returnedFromCheckoutRef.current) {
      window.scrollTo(0, 0);
      navigate(next ?? "/", { replace: true });
    } else {
      goBackOr(navigate, "/");
    }
  };

  const handleContinue = () => {
    haptic("light");
    track("paywall_cta_clicked", { source, platform });
    setBeat("plans");
  };

  const handlePlanSelect = (plan: PlanId) => {
    haptic("select");
    setSelectedPlan(plan);
    track("paywall_plan_selected", {
      source,
      selectedPlan: plan,
      platform,
    });
  };

  const handleCheckout = async () => {
    track("paywall_cta_clicked", {
      source,
      selectedPlan,
      platform,
    });
    const outcome = await startCheckout(selectedPlan, {
      source,
      entryPoint: "upgrade",
      withTrial,
    });
    if (outcome?.kind === "bought") {
      setStatusBanner({
        kind: "success",
        message: "You’re on Pro.",
      });
      toast.success("Pro is on");
    }
  };

  const handleManageSubscription = async () => {
    if (!user || manageLoading) return;
    track("manage_subscription_clicked", { source: "upgrade_page", platform });
    setManageLoading(true);
    const result = await manageSubscription(user.uid);
    if (!result.success && result.error) {
      toast.error(result.error);
    }
    setManageLoading(false);
  };

  // Visible status banner for checkout round-trip. The effect above
  // strips the URL param after the first render, so the banner is
  // captured in state: it takes the status on the first render and on
  // every change to a recognised one (adjusted during render), and it
  // outlives the param being stripped.
  const [statusBanner, setStatusBanner] = useState(() =>
    checkoutBanner(checkoutStatus)
  );
  const [bannerStatus, setBannerStatus] = useState(checkoutStatus);
  if (bannerStatus !== checkoutStatus) {
    setBannerStatus(checkoutStatus);
    const banner = checkoutBanner(checkoutStatus);
    if (banner) setStatusBanner(banner);
  }

  const canBuy = (!isPro || isInTrial) && !crossPlatformPro;
  // A build that cannot take a purchase shows no price and no checkout.
  const onSale = canSellInThisBuild();
  const leaveLabel = fromOnboarding ? "Continue with Free" : "Not now";

  // What leads, and what follows it: the job a lock sent them here for, or
  // the one that carries on what they already do.
  const [leadJob, ...otherJobs] = orderProJobs(
    proLooker(profile, jobForSource(source))
  );
  const examples = useProExamples(canBuy);
  const perMonth = selected ? perMonthLabel(selected) : null;

  const noticeBox = notice ? (
    <p
      role="status"
      className="text-xs text-foreground bg-muted rounded-lg px-3 py-2"
    >
      {notice}
    </p>
  ) : null;

  const footer = (
    <div className="space-y-1">
      {/* What Restore came to, on the page with no buy button to say it by. */}
      {shownBeat === "offer" && noticeBox}
      {platform === "ios" && onSale ? (
        <p className="text-micro text-muted-foreground text-center">
          Already purchased?{" "}
          <button
            type="button"
            onClick={handleRestore}
            disabled={loading || restoring}
            className="inline-flex items-center min-h-[44px] px-1 underline underline-offset-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
          >
            {restoring ? "Restoring…" : "Restore"}
          </button>
        </p>
      ) : null}
      <PaywallLegalLinks />
    </div>
  );

  return (
    <div className="space-y-4 compact-type">
      {/* Header: back on the plans beat, close on the offer beat. */}
      <header className="flex items-center justify-between min-h-11">
        {shownBeat === "plans" ? (
          <BackButton
            onClick={() => setBeat("offer")}
            aria-label="Back to the Pro overview"
          />
        ) : (
          <span aria-hidden="true" />
        )}
        {/* Same exit as the text button below; a distinct name so the two
            are not one control announced twice. */}
        <IconButton
          onClick={leave}
          aria-label="Close"
          className="-mr-2"
          icon={<X className="size-5 text-muted-foreground" />}
        />
      </header>

      {/* Checkout round-trip status banner */}
      {statusBanner && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "flex items-start gap-3 p-3 rounded-xl",
            statusBanner.kind === "success" && "bg-muted text-foreground",
            statusBanner.kind === "cancelled" &&
              "bg-muted text-muted-foreground",
            statusBanner.kind === "error" &&
              "bg-destructive/10 text-destructive-strong"
          )}
        >
          {statusBanner.kind === "success" && (
            <CheckCircle2
              className="size-4 mt-0.5 shrink-0 text-success-strong"
              aria-hidden="true"
            />
          )}
          {statusBanner.kind === "cancelled" && (
            <AlertCircle
              className="size-4 mt-0.5 shrink-0"
              aria-hidden="true"
            />
          )}
          {statusBanner.kind === "error" && (
            <XCircle className="size-4 mt-0.5 shrink-0" aria-hidden="true" />
          )}
          <p className="text-xs leading-snug">{statusBanner.message}</p>
        </div>
      )}

      {/* Sub1 P2 — Cross-platform Pro notice. Replaces the standard
          Manage button when the user is Pro on a different platform.
          Same visual frame as the regular Pro tile (consistent layout)
          but the copy + action route them to the correct platform. */}
      {crossPlatformPro === "ios_iap" && (
        <Card tone="flat" role="note" className="space-y-3">
          <div className="flex items-center gap-2">
            <Crown className="size-5 text-foreground" aria-hidden="true" />
            <p className="text-base font-semibold text-foreground">
              You’re a Pro member via the App Store
            </p>
          </div>
          {planLine}
          <p className="text-sm text-muted-foreground">
            Manage your subscription in your Apple Account. Apple doesn’t let us
            cancel or refund App Store subscriptions on your behalf.
          </p>
          {storeTrial && <TrialDetails trial={storeTrial} />}
          <a
            href="https://apps.apple.com/account/subscriptions"
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "w-full flex items-center justify-center gap-2 min-h-[44px] mt-1 rounded-xl",
              "bg-muted chip-edge text-foreground text-sm font-semibold",
              "hover:bg-muted/80",
              PRESS_BUTTON
            )}
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            <span>Open App Store subscriptions</span>
          </a>
        </Card>
      )}

      {crossPlatformPro === "stripe" && (
        <Card tone="flat" role="note" className="space-y-3">
          <div className="flex items-center gap-2">
            <Crown className="size-5 text-foreground" aria-hidden="true" />
            <p className="text-base font-semibold text-foreground">
              You’re a Pro member on the web
            </p>
          </div>
          {planLine}
          <p className="text-sm text-muted-foreground">
            Manage your subscription at troposfit.com. This account isn’t billed
            through the App Store.
          </p>
        </Card>
      )}

      {/* Already-Pro state — same-platform Pro user, standard Manage flow */}
      {!crossPlatformPro && tier === "pro" && !isInTrial && (
        <Card tone="flat" className="space-y-3">
          <div className="flex items-center gap-2">
            <Crown className="size-5 text-foreground" aria-hidden="true" />
            <p className="text-base font-semibold text-foreground">
              You’re on Pro
            </p>
          </div>
          {planLine}
          <p className="text-sm text-muted-foreground">
            Full access to all features.
          </p>
          {storeTrial && <TrialDetails trial={storeTrial} />}
          <ProIncludes />
          <Button
            variant="secondary"
            fullWidth
            onClick={handleManageSubscription}
            disabled={manageLoading}
            className="mt-1"
            leftIcon={
              manageLoading ? undefined : (
                <ExternalLink className="size-4" aria-hidden="true" />
              )
            }
          >
            {manageLoading ? (
              <Spinner
                size="sm"
                variant="muted"
                label="Opening subscription management"
              />
            ) : (
              <span>Manage subscription</span>
            )}
          </Button>
        </Card>
      )}

      {/* Trial state */}
      {isInTrial && (
        <Card tone="flat" className="space-y-2">
          <div className="flex items-center gap-2">
            <Crown className="size-4 text-foreground" aria-hidden="true" />
            <p className="text-sm font-medium text-foreground">
              Full Pro access
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            {trialDaysLeft} day{trialDaysLeft !== 1 ? "s" : ""} left on your
            free trial. Subscribe any time to keep all Pro features.
          </p>
        </Card>
      )}

      {/* ── Beat 1: the offer ─────────────────────────────────────── */}
      {canBuy &&
        shownBeat === "offer" &&
        (() => {
          // Setup and a trial's end each have their own headline; the job
          // that leads says the rest.
          const { heading: jobHeading, sub } =
            source === "score" ? SCORE_WORDS : PRO_JOB_WORDS[leadJob];
          const heading = fromOnboarding
            ? "Your plan is ready"
            : source === "trial_end" || source === "trial_strip"
              ? "Keep your Pro tools"
              : jobHeading;
          return (
            <section
              className="@container space-y-4"
              aria-labelledby="pro-offer-heading"
            >
              <div className="text-center space-y-2 pt-2">
                <p className="text-xs font-semibold text-primary">Tropos Pro</p>
                <h1
                  ref={beatHeadingRef}
                  tabIndex={-1}
                  id="pro-offer-heading"
                  className="text-h1 font-extrabold text-foreground text-balance focus:outline-none"
                >
                  {heading}
                </h1>
                <p className="text-sm text-muted-foreground max-w-[340px] mx-auto leading-relaxed">
                  {keepHyphens(sub)}
                </p>
              </div>

              {source === "score" ? (
                <ScoreLead />
              ) : (
                <ProJobLead
                  job={leadJob}
                  examples={examples}
                  meal={
                    // The recording of the real app when there is one to
                    // play; the drawn scan otherwise, and as the poster.
                    <ProDemoVideo
                      className="mx-auto max-w-[320px]"
                      label="Sample: Tropos reading a meal photo and filling in the macros"
                      fallback={<ScanDemo />}
                    />
                  }
                />
              )}

              {/* What else Pro does, and what Free keeps, before any price. */}
              <ProJobRows jobs={otherJobs} examples={examples} />
              <p className="text-xs text-muted-foreground text-pretty">
                {FREE_KEEPS}
              </p>

              {/* What it costs leads. With the trial, the trial and the price
              are one bold sentence, so the amount billed is as prominent as
              the trial (Guideline 3.1.2), and "No payment due today" is the
              reassurance under it rather than the headline over a page
              with no price on it. Sticky on mobile so the price and primary
              CTA stay reachable without scrolling past the full list. Its
              edge-to-edge margin is Layout's gutter, 16 px, not 1rem: in
              rem it grew with large text past the gutter it cancels, and
              the page scrolled sideways. On a small phone with large text
              it would cover the offer it sells, so there (in em, which
              follows the text) it takes its place at the page's foot. */}
              <div className="sticky bottom-0 z-10 -mx-[16px] space-y-3 border-t border-border bg-background px-[16px] pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] @max-[14em]:static md:static md:mx-0 md:border-t-0 md:bg-transparent md:px-0 md:pt-0 md:pb-0">
                {!onSale ? (
                  <ProNotOnSale />
                ) : !plans || !selected ? (
                  <PlanPricesPending
                    failed={pricesFailed}
                    onRetry={retryPrices}
                  />
                ) : withTrial ? (
                  <div className="space-y-1 text-center">
                    <p className="text-base font-bold text-foreground text-balance">
                      {getBilledPriceLine(selected, true)}
                    </p>
                    <YearLine
                      perMonth={perMonth}
                      saving={selected.savingsLabel}
                    />
                    <p className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
                      <Check
                        className="size-4 text-primary"
                        strokeWidth={3}
                        aria-hidden="true"
                      />
                      No payment due today
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1 text-center">
                    <p className="text-base font-bold text-foreground text-balance">
                      {getInlinePriceSummary(plans)}
                    </p>
                    <YearLine
                      prefix="The year is "
                      perMonth={perMonth}
                      saving={selected.savingsLabel}
                    />
                  </div>
                )}

                <div className="space-y-2">
                  {/* The app's primary button: it was a purple-to-teal gradient,
                  the one decorative gradient left on a button. */}
                  {onSale && plans && (
                    <Button
                      variant="neutral"
                      size="lg"
                      fullWidth
                      onClick={handleContinue}
                    >
                      Continue
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    fullWidth
                    className="text-muted-foreground"
                    onClick={leave}
                  >
                    {leaveLabel}
                  </Button>
                </div>
              </div>

              {/* Renewal terms belong under a price: with none yet there is
              nothing for them to qualify. */}
              {onSale && plans && (
                <p className="text-micro text-muted-foreground text-center leading-snug">
                  {withTrial
                    ? `Billing starts when your free trial ends. Cancel at least 24 hours before it ends and you pay nothing. ${getRenewalTerms(platform)}`
                    : getRenewalTerms(platform)}
                </p>
              )}
              {footer}
            </section>
          );
        })()}

      {/* ── Beat 2: choose a plan ─────────────────────────────────── */}
      {canBuy && onSale && plans && selected && shownBeat === "plans" && (
        <section className="space-y-4" aria-labelledby="pro-plans-heading">
          <div className="space-y-1">
            <h1
              ref={beatHeadingRef}
              tabIndex={-1}
              id="pro-plans-heading"
              className="text-h1 font-extrabold text-foreground focus:outline-none"
            >
              Choose your plan
            </h1>
            <p className="text-sm text-muted-foreground">
              {withTrial
                ? `${TRIAL_DAYS} days free on either plan. Cancel at least 24 hours before the trial ends and you pay nothing.`
                : "Both plans include everything in Pro."}
            </p>
          </div>

          {/* Plan cards select; the CTA below purchases. This page is the
              full pricing surface — it does not delegate to ProModal. */}
          <PlanPicker
            plans={plans}
            selectedPlan={selectedPlan}
            onSelect={handlePlanSelect}
            disabled={loading}
          />
          <p className="text-xs text-muted-foreground text-pretty">
            {FREE_KEEPS}
          </p>

          {/* Inline error from the checkout hook */}
          {error ? (
            <p
              role="alert"
              className="text-xs text-destructive-strong bg-destructive/10 rounded-lg px-3 py-2"
            >
              {error}
            </p>
          ) : null}
          {noticeBox}

          {/* Sub1a trial transparency — what actually happens, before the ask. */}
          {withTrial ? <TrialTimeline plan={selected} /> : null}

          {/* Direct purchase CTA — never opens another modal. The screen's
              one full-width filled button, so neutral (DS4 call 1a). */}
          <Button
            variant="neutral"
            size="lg"
            fullWidth
            onClick={handleCheckout}
            disabled={loading}
          >
            {loading ? (
              <>
                <Spinner
                  size="sm"
                  variant="current"
                  label="Starting checkout"
                />
                <span>Starting checkout…</span>
              </>
            ) : (
              <span>{getCheckoutCtaLabel(selected, withTrial)}</span>
            )}
          </Button>

          {/* Directly beneath the button: what it charges, after the trial
              when there is one, and that it renews. */}
          <RenewalDisclosure
            plan={selected}
            platform={platform}
            withTrial={withTrial}
          />
          <StepDetails failed={!!error} waiting={loading} />

          {footer}

          {/* Inline price-summary fallback for users who scrolled past
              the plan cards on a small viewport. */}
          <p className="sr-only">Pricing: {getInlinePriceSummary(plans)}.</p>
        </section>
      )}
    </div>
  );
}
