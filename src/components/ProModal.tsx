/**
 * ProModal — gated-feature paywall bottom sheet.
 *
 * Conversion-critical surface. Users land here when they tap a
 * Pro-locked feature (via ProGate) or any "Upgrade to Pro" entry
 * point that wants a quick checkout flow rather than full-page
 * pricing.
 *
 * Architecture (after the unification commit)
 * -------------------------------------------
 * Three things changed beyond the visual recovery:
 *
 *   1. `feature?: string` → `featureKey?: ProFeatureKey`. Closed
 *      TypeScript union, looked up against the shared
 *      `proFeatures` registry. Pre-unification ProGate forwarded
 *      display strings like "Adaptive TDEE" that never matched
 *      the modal's hero-key map — feature-specific copy never
 *      rendered for those callsites.
 *
 *   2. `initialPlan?: PlanId`. The Upgrade page used to open this
 *      modal as the checkout step regardless of which plan tile
 *      the user tapped, so a Monthly tap silently became a
 *      Yearly checkout (the spec's headline bug). The Upgrade
 *      page now does its own selection + direct checkout; this
 *      prop exists for any future callsite that wants to pre-
 *      select a plan when opening the modal.
 *
 *   3. Checkout state moved to the shared `useProCheckout` hook —
 *      one implementation for ProModal and Upgrade.tsx so they
 *      can't diverge on loading / error / auth handling.
 */
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import {
  DEFAULT_PLAN,
  findPlan,
  getCheckoutCtaLabel,
  type PlanId,
} from "@/lib/proPlans";
import { getProFeature, type ProFeatureKey } from "@/lib/proFeatures";
import { canSellInThisBuild, isNativeIOS } from "@/lib/purchaseProvider";
import ProNotOnSale from "@/components/paywall/ProNotOnSale";
import { useProCheckout } from "@/hooks/useProCheckout";
import TrialTimeline from "@/components/TrialTimeline";
import { useProPlanPrices } from "@/hooks/useProPlanPrices";
import { toast } from "@/lib/toast";
import {
  offersTrial,
  useStoreTrialEligibility,
} from "@/hooks/useStoreTrialEligibility";
import { track } from "@/lib/paywallAnalytics";
import {
  DAILY_AI_LIMITS,
  isCheckoutTrialEligible,
  useSubscription,
} from "@/lib/subscription";
import { Check, X } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Spinner } from "@/components/ui/Spinner";
import { Button } from "@/components/ui/Button";
import StepDetails from "@/components/StepDetails";
import { PaywallLegalLinks } from "@/components/paywall/PaywallLegalLinks";
import PlanPricesPending from "@/components/paywall/PlanPricesPending";
import PlanPicker from "@/components/paywall/PlanPicker";
import RenewalDisclosure from "@/components/paywall/RenewalDisclosure";
import ProPreview from "@/components/paywall/ProPreview";
import ScanTile from "@/components/paywall/ScanTile";
import { FREE_KEEPS } from "@/components/paywall/proIncludesCopy";

const DEFAULT_HERO = {
  title: "Upgrade to Pro",
  tagline: "AI food logging, plus a calorie target that adapts to you.",
};

const PRO_FEATURE_BULLETS: {
  label: string;
  sub: string;
}[] = [
  {
    // Not "unlimited": the server caps Pro photo scans (DAILY_AI_LIMITS).
    label: "AI food photo logging",
    sub: `Log meals from a photo, up to ${DAILY_AI_LIMITS.pro.image_ai} scans a day. No manual searching.`,
  },
  {
    label: "Adaptive calorie target",
    sub: "Your target learns from your real intake and weight trend.",
  },
];

interface Props {
  onClose: () => void;
  featureKey?: ProFeatureKey;
  /** Pre-select a plan when the modal opens. Defaults to the
   *  recommended plan (DEFAULT_PLAN). Used by entry points that
   *  want a specific plan focused — e.g. a "Save 52% with yearly"
   *  promo could pass "yearly" explicitly. */
  initialPlan?: PlanId;
}

export default function ProModal({ onClose, featureKey, initialPlan }: Props) {
  const [selectedPlan, setSelectedPlan] = useState<PlanId>(
    initialPlan ?? DEFAULT_PLAN
  );
  // Reset selection if the parent re-renders the modal with a different
  // initialPlan (defensive — current callsites always remount on open
  // so the useState initial covers it, but if the component ever
  // becomes controlled while staying mounted, this keeps it in sync).
  // Adjusted during render when the prop changes, not in an effect.
  const [syncedInitialPlan, setSyncedInitialPlan] = useState(initialPlan);
  if (syncedInitialPlan !== initialPlan) {
    setSyncedInitialPlan(initialPlan);
    if (initialPlan) setSelectedPlan(initialPlan);
  }
  const { loading, error, notice, startCheckout, requiresSignIn } =
    useProCheckout();
  const { user, profile } = useAuth();
  const { isPro } = useSubscription();
  const wasProRef = useRef(isPro);
  useEffect(() => {
    const wasPro = wasProRef.current;
    wasProRef.current = isPro;
    if (!wasPro && isPro) onClose();
  }, [isPro, onClose]);
  // The App Store's prices on the RC build, and no price until they come;
  // the pound plans on the web (IAP slice 3, #1099; Guideline 3.1.2), so
  // the displayed price matches Apple's sheet, a mismatch being an App
  // Review flag. The CTA, the timeline and the disclosure all read the
  // selected plan from these, never by id.
  const {
    plans,
    failed: pricesFailed,
    retry: retryPrices,
  } = useProPlanPrices(user?.uid);
  const selected = plans ? findPlan(plans, selectedPlan) : null;
  const storeTrialEligibility = useStoreTrialEligibility();

  // Sub1a P1 — trial offer eligibility (client-side hint; server is
  // authoritative via `hasUsedTrial` in checkoutTrial.js). Missing
  // profile (cold-start, race) defaults to true so the more generous
  // CTA wins on uncertainty — the server still rejects a second
  // trial if the user actually has `hasUsedTrial: true`. On the iPhone
  // the App Store has the last word: one trial per Apple ID.
  const withTrial = offersTrial(
    isCheckoutTrialEligible(profile),
    storeTrialEligibility,
    selectedPlan
  );

  const platform: "web" | "ios" = isNativeIOS() ? "ios" : "web";

  // Paywall view event — once per modal open, matching Upgrade and TrialOffer
  // so contextual feature-gate funnels are visible in conversion analytics.
  useEffect(() => {
    track("paywall_viewed", {
      source: featureKey ? "feature_gate" : "unknown",
      featureKey,
      platform,
    });
  }, [featureKey, platform]);

  // A store outage would otherwise read as a paywall nobody tapped.
  useEffect(() => {
    if (pricesFailed)
      track("paywall_prices_failed", {
        source: featureKey ? "feature_gate" : "unknown",
        featureKey,
        platform,
      });
  }, [pricesFailed, featureKey, platform]);
  // A build that cannot take a purchase shows no price, no checkout and no
  // Restore (`canSellInThisBuild`).
  const onSale = canSellInThisBuild();
  const showRestore = isNativeIOS() && onSale;

  const feature = getProFeature(featureKey);
  const showsTargetPreview =
    featureKey === "adaptive_tdee" || featureKey === "adaptive_macros";

  // Hero derived from the registry when a featureKey is supplied,
  // otherwise the generic upgrade hero.
  const hero = feature
    ? {
        title: feature.title,
        tagline: feature.tagline,
      }
    : DEFAULT_HERO;

  const handlePlanSelect = (plan: PlanId) => {
    setSelectedPlan(plan);
    track("paywall_plan_selected", {
      source: featureKey ? "feature_gate" : "unknown",
      featureKey,
      selectedPlan: plan,
      platform,
    });
  };

  const handleCheckout = async () => {
    track("paywall_cta_clicked", {
      source: featureKey ? "feature_gate" : "unknown",
      featureKey,
      selectedPlan,
      platform,
    });
    const outcome = await startCheckout(selectedPlan, {
      source: featureKey ? "feature_gate" : "unknown",
      featureKey,
      withTrial,
    });
    if (outcome?.kind === "bought") {
      toast.success("Pro is on");
      onClose();
    }
  };

  // Restore purchases is iOS-only. `restorePurchases()` on web
  // returns an error — rendering the link there was an anti-pattern
  // (links that don't work).
  const handleRestore = async () => {
    track("restore_purchases_clicked", {
      source: featureKey ? "feature_gate" : "unknown",
      featureKey,
      platform,
    });
    const { restorePurchases } = await import("@/lib/purchaseProvider");
    const result = await restorePurchases(user?.uid);
    if (result.success) {
      toast.success("Purchases restored");
      onClose();
    } else if (result.error) {
      toast.error(result.error);
    }
  };

  // CTA label flips when there's no user — never leave a checkout
  // button disabled with no explanation. When the user is eligible
  // for the Sub1a P1 free trial, the trial CTA copy supersedes the
  // plan-priced default.
  const ctaLabel = requiresSignIn
    ? "Sign in to start Pro"
    : selected
      ? getCheckoutCtaLabel(selected, withTrial)
      : null;

  const featureList = (
    <ul
      className="min-w-0 flex-1 space-y-2 self-center"
      aria-label="Pro features"
    >
      {PRO_FEATURE_BULLETS.map((f) => (
        <li key={f.label} className="flex items-start gap-2.5">
          <Check
            className="mt-0.5 size-4 shrink-0 text-primary"
            strokeWidth={3}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-tight text-foreground">
              {f.label}
            </p>
            <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
              {f.sub}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <BottomSheet
      open
      onOpenChange={(next) => {
        if (!next && !loading) onClose();
      }}
      title={hero.title}
      description={hero.tagline}
      hideHeader
      maxHeight="max-h-[92dvh]"
      dismissible={!loading}
    >
      {/* Header strip — visual drag handle + close X. hideHeader on
          the primitive lets us own this layout; BottomSheet emits a
          sr-only Drawer.Title + Drawer.Description for SRs. */}
      <div className="relative shrink-0 px-5 pt-3 pb-1">
        <div
          className="w-10 h-1 rounded-full sheet-handle mx-auto"
          aria-hidden="true"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close upgrade modal"
          disabled={loading}
          className="absolute top-2 right-3 size-11 rounded-full flex items-center justify-center text-muted-foreground hover:bg-muted active:scale-[0.97] transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-40"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable body — matches TrialOffer's §14w layout so the product,
          features, and PlanPicker fit comfortably without tinted icon boxes. */}
      <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-4">
        <div className="space-y-2 pr-8">
          <p className="text-xs font-semibold text-primary">Tropos Pro</p>
          <h2 className="text-h2 font-extrabold leading-tight tracking-tight text-foreground text-balance">
            {hero.title}
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {hero.tagline}
          </p>
        </div>

        {showsTargetPreview ? (
          <>
            <ProPreview frames={["target"]} variant="single" />
            {featureList}
          </>
        ) : (
          <div className="@container">
            <div className="flex items-stretch gap-3">
              {/* Its widest in rem, as the trial offer's is: in px its
                  caption overflowed at large text on a wide screen. */}
              <ScanTile className="min-h-[7rem] w-[32%] max-w-[7.75rem] shrink-0 @max-[16em]:hidden" />
              {featureList}
            </div>
          </div>
        )}

        <div className="space-y-1">
          <p className="text-xs text-muted-foreground leading-snug">
            Also includes training-day macros, adaptive running paces, Apple
            Health readiness, full history, and half, full, and ultra race
            plans.
          </p>
          <p className="text-xs text-muted-foreground leading-snug">
            {FREE_KEEPS}
          </p>
        </div>

        {/* Plan selector — shared with the Upgrade page. */}
        {!onSale ? (
          <ProNotOnSale />
        ) : plans ? (
          <div className="space-y-4">
            <PlanPicker
              plans={plans}
              selectedPlan={selectedPlan}
              onSelect={handlePlanSelect}
              disabled={loading}
            />
            {/* Sub1a trial transparency — lives in the scroll body so short
                phones and 2x text keep room for the plans above the footer. */}
            {selected && withTrial ? <TrialTimeline plan={selected} /> : null}
          </div>
        ) : (
          <PlanPricesPending failed={pricesFailed} onRetry={retryPrices} />
        )}
      </div>

      {/* Sticky footer — CTA + disclosure + optional restore. */}
      <div className="shrink-0 border-t border-border bg-background px-5 pt-3 pb-3 space-y-2">
        {error ? (
          <p
            role="alert"
            className="text-xs text-destructive-strong bg-destructive/10 rounded-lg px-3 py-2"
          >
            {error}
          </p>
        ) : null}
        {notice ? (
          <p
            role="status"
            className="text-xs text-foreground bg-muted rounded-lg px-3 py-2"
          >
            {notice}
          </p>
        ) : null}

        {onSale && selected ? (
          <>
            {/* The app's primary button, as Upgrade's are: it was a
                purple-to-teal gradient. */}
            <Button
              size="lg"
              fullWidth
              onClick={handleCheckout}
              disabled={loading}
            >
              {loading ? (
                <>
                  <Spinner
                    size="sm"
                    variant="inverse"
                    label="Starting checkout"
                  />
                  <span>Starting checkout…</span>
                </>
              ) : (
                <span>{ctaLabel}</span>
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
          </>
        ) : onSale ? null : (
          <Button size="lg" variant="secondary" fullWidth onClick={onClose}>
            Close
          </Button>
        )}

        {showRestore ? (
          <div className="text-center">
            <button
              type="button"
              onClick={handleRestore}
              disabled={loading}
              className="inline-flex items-center justify-center min-h-[44px] px-2 text-micro text-muted-foreground underline underline-offset-2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
            >
              Restore purchases
            </button>
          </div>
        ) : null}

        <PaywallLegalLinks />
      </div>
    </BottomSheet>
  );
}
