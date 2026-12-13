import { useAccountDeletionStatus } from "@/hooks/useAccountDeletionStatus";
/**
 * SettingsAccount — the account: its plan, its sign-in, its data, and the
 * way out (Set1.2).
 *
 * Since Trim1 call 7 (the owner, 11 November 2026: "streamline all") it
 * carries what two near-empty Settings pages held. Subscription was one
 * button and the AI usage line, both of which opened the Pro page for a
 * free account. Your data was the three exports and the way into recently
 * deleted meals. During setup, and while a deletion is pending, the page
 * is the sign-in and the way out alone.
 */
import { Suspense, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowDownUp, ChevronDown, Trash2 } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { lazyRetry } from "@/lib/lazyRetry";
import {
  HEALTH_CONSENT_STEP,
  loadOnboardingDraft,
  ONBOARDING_MAX_STEP,
  ONBOARDING_STEP_IDS,
} from "@/lib/onboardingDraft";
import { DELETE_ACCOUNT_ANCHOR } from "@/lib/healthConsent";
import { track as trackLifecycle } from "@/lib/lifecycleAnalytics";
import { profileMaxHr } from "@/lib/maxHeartRate";
import SettingsSection from "@/components/settings/SettingsSection";
import AccountSection from "@/components/settings/AccountSection";
import SecuritySection from "@/components/settings/SecuritySection";
import SubscriptionCard from "@/components/settings/SubscriptionCard";
import AiUsageSection from "@/components/settings/AiUsageSection";
import TrackSettingsSectionView from "@/components/settings/TrackSettingsSectionView";
import DataExportSection from "@/components/settings/DataExportSection";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import { cn } from "@/lib/utils";

const DataImportSection = lazyRetry(
  () => import("@/components/settings/DataImportSection")
);

export default function SettingsAccount({
  duringSetup = false,
  back,
}: {
  duringSetup?: boolean;
  /** Where the page's back link goes, when not Settings or setup: the
   *  health-details agreement an older account meets before the app. */
  back?: { to: string; label: string };
}) {
  const navigate = useNavigate();
  const { hash } = useLocation();
  const { user, profile, signOut } = useAuth();
  const deletion = useAccountDeletionStatus(user?.uid);
  const [dataToolsOpen, setDataToolsOpen] = useState(false);
  /* The plan and the data belong to a finished account in good standing:
     setup has neither yet, and an account on its way out is offered
     nothing to buy and nothing new to open. */
  const settled =
    !duringSetup &&
    !!profile?.onboardingComplete &&
    !deletion.pending &&
    !deletion.completed;
  /* Signing out of an unfinished setup (or out of an account deleted
     during it) is the one way to leave onboarding the app can see:
     closing the app looks the same as pausing. The step comes from the
     saved answers (A1b pin 4), read before signing out, and the event goes
     once the sign-out has worked. `duringSetup` alone does not mean setup:
     a finished account with a deletion pending gets this page too. */
  const leave = async () => {
    const leaving =
      duringSetup && user && !profile?.onboardingComplete ? user.uid : null;
    const saved = leaving
      ? loadOnboardingDraft(leaving, ONBOARDING_MAX_STEP)?.step
      : undefined;
    await signOut();
    /* Leaving from the health-details agreement says nothing of where:
       that would tell analytics the person did not agree (Priv1 call 1). */
    if (leaving)
      trackLifecycle(
        "onboarding_abandoned",
        saved === undefined || saved === HEALTH_CONSENT_STEP
          ? {}
          : { step: ONBOARDING_STEP_IDS[saved] }
      );
  };

  /* A link to Delete account (from the health-details agreement, and from
     Social & privacy's line about it) lands on it. */
  useEffect(() => {
    if (hash !== `#${DELETE_ACCOUNT_ANCHOR}`) return;
    document
      .getElementById(DELETE_ACCOUNT_ANCHOR)
      ?.scrollIntoView?.({ block: "center", behavior: "instant" });
  }, [hash]);

  return (
    <SettingsSection
      title="Account"
      subtitle={
        settled ? "Plan, sign-in, your data" : "Email, password, sign out"
      }
      section="account"
      backTo={back?.to ?? (duringSetup ? "/" : undefined)}
      backLabel={back?.label ?? (duringSetup ? "Setup" : undefined)}
    >
      {settled && (
        <>
          <TrackSettingsSectionView section="subscription">
            <SubscriptionCard />
          </TrackSettingsSectionView>
          {/* Its own analytics section, as it was on the Subscription
              page: `ai_usage` is a member of the closed `SettingsSection`
              union, and a member no page reported is how the line was
              once found unreachable. */}
          <TrackSettingsSectionView section="ai_usage">
            <AiUsageSection />
          </TrackSettingsSectionView>
        </>
      )}
      {!deletion.pending && !deletion.completed && (
        <SecuritySection key={user?.uid} inline user={user} />
      )}
      {settled && (
        <TrackSettingsSectionView section="data_storage">
          <div className="space-y-4">
            <SettingsGroup title="Your data">
              <li>
                <button
                  type="button"
                  aria-expanded={dataToolsOpen}
                  onClick={() => setDataToolsOpen((v) => !v)}
                  className="w-full min-h-[44px] flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary transition-colors"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <ArrowDownUp
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">
                        Import &amp; export data
                      </p>
                      <p className="text-xs text-muted-foreground">
                        CSV, GPX, TCX &amp; full JSON backup
                      </p>
                    </div>
                  </div>
                  <ChevronDown
                    className={cn(
                      "size-4 shrink-0 text-muted-foreground transition-transform",
                      dataToolsOpen && "rotate-180"
                    )}
                    aria-hidden="true"
                  />
                </button>
              </li>
              <SettingsRow
                icon={Trash2}
                label="Recently deleted meals"
                description="Restore or delete permanently"
                onClick={() => navigate("/settings/recently-deleted-meals")}
              />
            </SettingsGroup>
            {dataToolsOpen && (
              <div className="space-y-4">
                <DataExportSection
                  user={user}
                  emailConsent={profile?.emailConsent}
                />
                <Suspense fallback={null}>
                  <DataImportSection
                    user={user}
                    distanceUnit={profile?.preferredDistanceUnit}
                    liftWeightUnit={
                      profile?.liftingWeightUnit ??
                      (profile?.preferredWeightUnit === "lbs" ? "lbs" : "kg")
                    }
                    bodyWeightUnit={profile?.preferredWeightUnit}
                    weightKg={profile?.weightKg}
                    maxHeartRate={profileMaxHr(profile).maxHr || null}
                  />
                </Suspense>
              </div>
            )}
          </div>
        </TrackSettingsSectionView>
      )}
      <AccountSection inline user={user} signOut={leave} />
    </SettingsSection>
  );
}
