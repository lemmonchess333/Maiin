/**
 * The trial offer that ends setup (Biz1 call 3, Q72; A6 call 2).
 *
 * One screen, after `completeOnboarding` has built the plan and before
 * Home: the plan just built, its week as Home will draw it
 * (`TrialPlanCard`, owner, 19 December 2026, DESIGN_DECISIONS §14y; on a
 * short screen it follows the offer), three reasons for Pro beside a meal
 * photo being read (`ScanTile`), the small print, the plans, the trial with
 * what it then costs, and a plain Not now. The layout is the owner's
 * (25 December 2026, DESIGN_DECISIONS §14at), at the text sizes it was
 * chosen at (`compact-type`).
 * Every way off it goes Home: Not now, a purchase, a sheet closed, a
 * purchase that failed (its toast says why) and one the store is still
 * approving (its toast says what is awaited). One trial per account
 * (`meetsTrialOffer`): an account that has had one, or is Pro, is sent
 * Home before anything is drawn.
 *
 * On the iPhone the plans are the App Store's, read through RevenueCat
 * (`useProPlanPrices`), and no price shows until they arrive. On the web
 * build, the preview surface, it renders the same and, like /upgrade
 * there, says Pro is not on sale in place of the price and the button
 * (`canSellInThisBuild`).
 *
 * App Store Guideline 3.1.2 and DESIGN_GUIDE §14n (54): the price and its
 * period sit directly under the button (`RenewalDisclosure`), the trial
 * names the day it charges and the last day to cancel (`TrialTimeline`),
 * Restore is on the iPhone, and the Terms and the Privacy Policy are
 * linked. The trial itself is the store's introductory offer; the launch
 * event `trial_started` is sent once the server has it (`launchEvents.ts`).
 */
import { useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Check } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { DEFAULT_PLAN, findPlan, getCheckoutCtaLabel } from "@/lib/proPlans";
import type { PlanId } from "@/lib/proPlans";
import { canSellInThisBuild, isNativeIOS } from "@/lib/purchaseProvider";
import { PENDING_MESSAGE } from "@/lib/checkoutFlow";
import { useProCheckout } from "@/hooks/useProCheckout";
import { useProPlanPrices } from "@/hooks/useProPlanPrices";
import {
  offersTrial,
  useStoreTrialEligibility,
} from "@/hooks/useStoreTrialEligibility";
import { isCheckoutTrialEligible } from "@/lib/subscription";
import { track } from "@/lib/paywallAnalytics";
import { trackTrialOfferViewed } from "@/lib/firstRunEvents";
import {
  forgetTrialOfferWebCheckout,
  meetsTrialOffer,
  trialOfferLater,
  trialOfferLead,
  trialOfferRaceLine,
  trialOfferReasons,
  TRIAL_OFFER_COPY,
} from "@/lib/trialOffer";
import { FREE_KEEPS } from "@/components/paywall/proIncludesCopy";
import TrialPlanCard from "@/components/paywall/TrialPlanCard";
import { useFirstWeek } from "@/hooks/useFirstWeek";
import { trialPlanCard } from "@/lib/trialPlanCard";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/Button";
import PlanPicker from "@/components/paywall/PlanPicker";
import ScanTile from "@/components/paywall/ScanTile";
import RenewalDisclosure from "@/components/paywall/RenewalDisclosure";
import PlanPricesPending from "@/components/paywall/PlanPricesPending";
import ProNotOnSale from "@/components/paywall/ProNotOnSale";
import { PaywallLegalLinks } from "@/components/paywall/PaywallLegalLinks";
import TrialTimeline from "@/components/TrialTimeline";
import StepDetails from "@/components/StepDetails";
import { SkeletonText } from "@/components/LoadingSkeleton";
import { RaceLead } from "@/components/paywall/ProJobLead";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { raceExample, trainingDayMacros } from "@/lib/proExamples";
import { cn } from "@/lib/utils";
import { keepHyphens } from "@/utils/formatters";
import { isProRaceDistance } from "@/lib/racePlanAccess";
import { trainingKind } from "@/lib/trainingKind";

/** The analytics source of every paywall event this screen sends: the
 *  offer that follows setup. */
const SOURCE = "onboarding" as const;

/** An iPhone SE, or a small phone set to Display Zoom: 568 pt tall. The plan
 *  card and the footer left no line of the offer on it. */
const SHORT_SCREEN = "(max-height: 640px)";

export default function TrialOffer() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  /* Read once: a trial started here turns the account Pro, and the screen
     must not send itself Home under the person mid-purchase. */
  const [meets] = useState(() => meetsTrialOffer(profile));
  const uid = user?.uid ?? "";
  const platform: "web" | "ios" = isNativeIOS() ? "ios" : "web";
  const onSale = canSellInThisBuild();
  const { plans, failed, retry } = useProPlanPrices(user?.uid);
  const storeTrialEligibility = useStoreTrialEligibility();
  const [selectedPlan, setSelectedPlan] = useState<PlanId>(DEFAULT_PLAN);
  const [restoring, setRestoring] = useState(false);
  const restoringRef = useRef(false);
  const selected = plans ? findPlan(plans, selectedPlan) : null;
  const withTrial = offersTrial(
    isCheckoutTrialEligible(profile),
    storeTrialEligibility,
    selectedPlan
  );
  const { loading, error, notice, startCheckout, sayNotRestored } =
    useProCheckout();
  const short = useMediaQuery(SHORT_SCREEN);
  /* The plan just built, as Home will draw its week (`TrialPlanCard`). */
  const { read: weekRead, today } = useFirstWeek();
  const planWords =
    weekRead.status === "ready"
      ? trialPlanCard({
          week: weekRead.week,
          which: weekRead.which,
          today,
          profile,
          programState: weekRead.programState,
        })
      : null;

  useEffect(() => {
    if (!meets || !uid) return;
    trackTrialOfferViewed(uid);
    track("paywall_viewed", { source: SOURCE, platform });
  }, [meets, uid, platform]);

  /* With the offer on screen no checkout from it is away. One left with
     the browser's Back comes back here, the page loaded again or restored
     from the back-forward cache, and its note goes; so does leaving the
     offer in the app. */
  useEffect(() => {
    if (!uid) return;
    forgetTrialOfferWebCheckout(uid);
    const shownAgain = (event: PageTransitionEvent) => {
      if (event.persisted) forgetTrialOfferWebCheckout(uid);
    };
    window.addEventListener("pageshow", shownAgain);
    return () => {
      window.removeEventListener("pageshow", shownAgain);
      forgetTrialOfferWebCheckout(uid);
    };
  }, [uid]);

  if (!meets) return <Navigate to="/" replace />;

  /* Home opens at its top: the app keeps a page's scroll across a route
     change, and this screen can be scrolled on a small phone. */
  const goHome = () => {
    window.scrollTo(0, 0);
    navigate("/", { replace: true });
  };

  const startTrial = async () => {
    track("paywall_cta_clicked", { source: SOURCE, selectedPlan, platform });
    // The website's checkout returns to /upgrade, which sends it on Home.
    const outcome = await startCheckout(selectedPlan, {
      source: SOURCE,
      entryPoint: "upgrade",
      withTrial,
      fromTrialOffer: true,
    });
    // Nothing began (one already running): stay.
    if (!outcome) return;
    // The web checkout has the window; its return goes Home (Upgrade).
    if (outcome.kind === "redirected") return;
    // Sheet dismissed or checkout failed: stay on the offer so the person can
    // switch plan, read the inline error, or retry. "Not now" always goes Home.
    if (outcome.kind === "cancelled" || outcome.kind === "failed") return;
    if (outcome.kind === "pending") {
      // Pro is on another account and nothing is on its way here, so stay
      // and leave the sentence up to be read.
      if (outcome.pending === "other-account") return;
      toast.success(PENDING_MESSAGE[outcome.pending]);
    }
    goHome();
  };

  const restore = async () => {
    if (restoringRef.current) return;
    restoringRef.current = true;
    setRestoring(true);
    try {
      track("restore_purchases_clicked", { source: SOURCE, platform });
      const { restorePurchases } = await import("@/lib/purchaseProvider");
      const result = await restorePurchases(user?.uid);
      if (result.success) {
        toast.success("Purchases restored");
        goHome();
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

  const canBuy = onSale && !!plans && !!selected;
  const plan = weekRead.status === "ready" ? weekRead.programState : null;
  const raceDistance = profile?.raceGoal?.distance;
  const freeWeekUsed = profile?.racePlanFreeWeekUsed === true;
  const proRace = isProRaceDistance(raceDistance) ? raceDistance : null;
  /* The macros line is said of the plan on the card while it has sessions
     in it, and while the week is read, which most plans do: a line that
     changed when the read landed would move the list under it. */
  const macrosShift = trainingDayMacros(profile) !== null;
  const raceLine = trialOfferRaceLine({
    proRace,
    freeWeekUsed,
    runPlan: plan?.runPlan,
    today,
    withTrial: onSale && withTrial,
  });
  // A target set by hand is one Pro never moves.
  const pinnedTarget = !!profile?.customCalorieTarget;
  const reasons = trialOfferReasons({
    proRace,
    freeWeekUsed,
    macrosShift,
    planMacros: weekRead.status === "loading" || planWords !== null,
    pinnedTarget,
  });
  const later = trialOfferLater(reasons, pinnedTarget);

  const planCard = (
    <TrialPlanCard read={weekRead} today={today} words={planWords} />
  );
  // The picture is of the line that leads: the race plan's weeks for a plan
  // that waits on Pro today, a meal being read for everyone else.
  const raceLeads = proRace !== null && freeWeekUsed;
  const benefits = (
    <ul
      aria-label="What Pro adds"
      className="min-w-0 flex-1 space-y-2 self-center"
    >
      {reasons.map((line) => (
        <li key={line} className="flex items-start gap-[6px] text-sm">
          <Check
            className="size-4 text-primary mt-0.5 shrink-0"
            strokeWidth={3}
            aria-hidden="true"
          />
          <span>{keepHyphens(line)}</span>
        </li>
      ))}
    </ul>
  );

  return (
    <div
      id="main-content"
      className="compact-type h-dvh md:h-auto md:min-h-dvh md:justify-center flex flex-col bg-background text-foreground px-[16px] max-w-lg mx-auto"
      style={{
        paddingTop: "max(1rem, env(safe-area-inset-top))",
        // The 16px gutter, clear of the iPhone Duo's side column (0 on a
        // portrait iPhone).
        paddingLeft: "calc(var(--safe-left) + 16px)",
        paddingRight: "calc(var(--safe-right) + 16px)",
        paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
      }}
    >
      {/* The offer scrolls over a pinned footer. On a small phone with large
          text the footer left one line of it, so there (in em, which
          follows the text) the two scroll as one. */}
      <div className="@container flex min-h-0 flex-1 flex-col md:flex-none">
        <div className="flex min-h-0 flex-1 flex-col @max-[14em]:block @max-[14em]:overflow-y-auto">
          <div className="-mx-[16px] flex-1 px-[16px] md:flex-none overflow-y-auto md:overflow-visible min-h-0 pt-5 pb-6 space-y-5 @max-[14em]:overflow-visible">
            <section
              className="space-y-3"
              aria-labelledby="trial-offer-heading"
            >
              {!short && planCard}
              <h1
                id="trial-offer-heading"
                className="text-h1 font-extrabold text-balance"
              >
                {/* Where nothing is on sale, no trial is promised. */}
                {TRIAL_OFFER_COPY.title(onSale && withTrial)}
              </h1>
              <p className="text-base text-muted-foreground">
                {trialOfferLead({
                  proRace,
                  lifts: trainingKind(profile, plan).lifts,
                  freeWeekUsed,
                })}
              </p>
              {/* The product beside its words (owner, 6 December 2026,
              DESIGN_GUIDE §14w): a meal photo being read, as tall as the
              list. Where the text is large enough that the list needs
              the whole width, the photo gives way. Its widest is in rem,
              as its height is: in px it stayed 124 wide wherever large
              text still left room for it (a wider phone, the iPhone Duo),
              and its caption overflowed the tile. */}
              {raceLeads ? (
                <div
                  className={cn(
                    "flex gap-3 pt-1",
                    // A short screen has room for the list, not both.
                    short ? "flex-col-reverse" : "flex-col"
                  )}
                >
                  <RaceLead
                    race={raceExample(profile, plan)}
                    loading={weekRead.status === "loading"}
                  />
                  {benefits}
                </div>
              ) : (
                <div className="@container pt-1">
                  <div className="flex items-stretch gap-[10px]">
                    <ScanTile className="min-h-[7rem] w-[32%] max-w-[7.75rem] shrink-0 @max-[16em]:hidden" />
                    {benefits}
                  </div>
                </div>
              )}
              {raceLine && (
                <p className="min-h-[2.75em] text-sm text-foreground leading-snug text-pretty">
                  {weekRead.status === "loading" ? (
                    <SkeletonText>{raceLine}</SkeletonText>
                  ) : (
                    raceLine
                  )}
                </p>
              )}
              {later && (
                <p className="text-xs text-muted-foreground leading-snug">
                  {keepHyphens(later)}
                </p>
              )}
              {short && planCard}
            </section>

            {!onSale ? (
              <ProNotOnSale />
            ) : !plans || !selected ? (
              <PlanPricesPending failed={failed} onRetry={retry} />
            ) : (
              <div className="space-y-4">
                <PlanPicker
                  plans={plans}
                  selectedPlan={selectedPlan}
                  onSelect={(plan) => {
                    setSelectedPlan(plan);
                    track("paywall_plan_selected", {
                      source: SOURCE,
                      selectedPlan: plan,
                      platform,
                    });
                  }}
                  disabled={loading || restoring}
                />
                <p className="text-xs text-muted-foreground leading-snug text-pretty">
                  {FREE_KEEPS}
                </p>
                {withTrial && <TrialTimeline plan={selected} />}
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="text-xs text-destructive-strong bg-destructive/10 rounded-lg px-3 py-2"
              >
                {error}
              </p>
            )}
            {notice && (
              <p
                role="status"
                className="text-xs text-foreground bg-muted rounded-lg px-3 py-2"
              >
                {notice}
              </p>
            )}

            <div className="space-y-2">
              {platform === "ios" && onSale && (
                <p className="text-micro text-muted-foreground text-center">
                  Already purchased?{" "}
                  <button
                    type="button"
                    onClick={() => void restore()}
                    disabled={loading || restoring}
                    className="inline-flex items-center min-h-11 px-1 underline underline-offset-2 disabled:opacity-50"
                  >
                    {restoring ? "Restoring…" : "Restore"}
                  </button>
                </p>
              )}
              <PaywallLegalLinks />
              {short && canBuy && (
                <RenewalDisclosure
                  plan={selected}
                  platform={platform}
                  withTrial={withTrial}
                  part="terms"
                />
              )}
            </div>
          </div>

          <footer
            className={cn(
              "shrink-0 border-t border-border space-y-2",
              short ? "pt-3" : "pt-4"
            )}
          >
            {canBuy && (
              <>
                {withTrial && (
                  <p className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground">
                    <Check
                      className="size-4 text-primary"
                      strokeWidth={3}
                      aria-hidden="true"
                    />
                    No payment due today
                  </p>
                )}
                <Button
                  variant="neutral"
                  size="lg"
                  fullWidth
                  loading={loading}
                  onClick={() => void startTrial()}
                >
                  {getCheckoutCtaLabel(selected, withTrial)}
                </Button>
                <RenewalDisclosure
                  plan={selected}
                  platform={platform}
                  withTrial={withTrial}
                  // The renewal terms scroll with the offer on a short
                  // screen. The price stays under the button, and so does
                  // the way out.
                  part={short ? "price" : undefined}
                />
                <StepDetails failed={!!error} waiting={loading} />
              </>
            )}
            <Button
              variant={canBuy ? "ghost" : "secondary"}
              size={canBuy ? "md" : "lg"}
              fullWidth
              className={canBuy ? "text-muted-foreground" : undefined}
              disabled={loading}
              onClick={goHome}
            >
              {TRIAL_OFFER_COPY.notNow}
            </Button>
          </footer>
        </div>
      </div>
    </div>
  );
}
