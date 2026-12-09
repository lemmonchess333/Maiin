/**
 * SettingsRunPlan — the dedicated run-plan editing screen.
 *
 * The focused destination for the Run tab's "Edit run plan" (on the race
 * card, or at the tab's foot for a free runner) and its "Set a race goal"
 * entry. Renders RunPlanSettings (running only: the race, its runway and
 * the run days) so editing the run plan does not drop the user into the
 * full onboarding-style ProgrammeSettings editor. It is a row on the
 * Settings list since Trim1 call 2; it sat under a Programme page before.
 * Voice cues for runs, from Settings → Workouts, are here too (call 7).
 *
 * Adjust this week (Run13) is not here: it adjusts the race plan's week,
 * so its one entry is the race card on Train's Run tab, where that week
 * is on screen.
 */
import { useLocation } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { useSubscription } from "@/lib/subscription";
import { useProgram } from "@/features/program/useProgram";
import SettingsSection from "@/components/settings/SettingsSection";
import RunPlanSettings from "@/components/program/RunPlanSettings";
import RunFitnessSection from "@/components/settings/RunFitnessSection";
import HeartRateZonesSection from "@/components/settings/HeartRateZonesSection";
import HeartRateSensorSection from "@/components/settings/HeartRateSensorSection";
import VoiceCuesPref from "@/components/settings/VoiceCuesPref";

export default function SettingsRunPlan() {
  const location = useLocation();
  const navState = location.state as {
    backTo?: string;
    backLabel?: string;
  } | null;
  const backTo = navState?.backTo === "/program" ? navState.backTo : undefined;
  const backLabel = backTo ? (navState?.backLabel ?? "Train") : undefined;

  const { profile, updateProfile, refreshProfile } = useAuth();
  const { isPro } = useSubscription();
  const { programState, readiness, recentLayoff } = useProgram();

  if (!profile) {
    // Brief auth-resolution window; route guards keep signed-out users out.
    return (
      <SettingsSection title="Run plan" backTo={backTo} backLabel={backLabel} />
    );
  }

  return (
    <SettingsSection
      title="Run plan"
      subtitle="Your goal, run days and zones"
      backTo={backTo}
      backLabel={backLabel}
    >
      <RunPlanSettings
        key={profile.uid}
        profile={profile}
        programState={programState}
        readiness={readiness}
        recentLayoff={recentLayoff}
        refreshProfile={refreshProfile}
        isPro={isPro}
      />
      <VoiceCuesPref
        key={`cues-${profile.uid}`}
        profile={profile}
        updateProfile={updateProfile}
      />

      {/*
        The two running-FITNESS inputs, below the plan they feed.
        Both shipped built and rendered by nothing (#1921), which for
        `HeartRateZonesSection` meant `profile.maxHeartRate` had three
        readers — DayActionSheet, ProgrammeRunSection, useHeartRate — and
        no way for a user to set it, so every one of them fell back to the
        Tanaka age estimate permanently. `RunFitnessSection` was claimed
        in writing by `PaceInsightCard`'s own header ("Used both in
        Settings (RunFitnessSection) and post-run (RunSummary)").

        Here because this page is the running-only destination and both
        are running physiology.
      */}
      <RunFitnessSection profile={profile} updateProfile={updateProfile} />
      {/* The sensor sits above the zones it reads against. */}
      <HeartRateSensorSection />
      <HeartRateZonesSection updateProfile={updateProfile} />
    </SettingsSection>
  );
}
