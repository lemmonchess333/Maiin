/**
 * SettingsCoachVoice: who talks the person through a session, and in which
 * ones. A row of its own on the Settings list (23 December 2026): the voices
 * were under Run plan, where someone who only lifts had no reason to look.
 *
 * Each switch is the start of a session, not a lock: a run's own setup and
 * the button in a workout's header change it there too.
 */
import { useRef, useState } from "react";
import CoachPicker, { AI_VOICES_LINE } from "@/components/run/CoachPicker";
import { SettingsGroup, SettingsRow } from "@/components/settings/SettingsList";
import SettingsSection from "@/components/settings/SettingsSection";
import SectionHeading from "@/components/ui/SectionHeading";
import { Toggle } from "@/components/ui/Toggle";
import { liftSampleCue } from "@/features/program/liftCues";
import { useAuth, type UserProfile } from "@/lib/auth";
import { coachVoiceOf, type CoachVoice } from "@/lib/coachVoice";
import { haptic } from "@/lib/haptic";
import { resolveLiftUnit } from "@/lib/liftLoad";
import { track } from "@/lib/settingsAnalytics";

/** A profile field changed here at once and put back if the save fails. The
 *  newest change wins: an older one failing late leaves it alone. */
function useSavedChoice<T>(
  start: T,
  save: (next: T) => Promise<{ ok: boolean }>
): [T, (next: T) => Promise<void>] {
  const [value, setValue] = useState(start);
  const latest = useRef(0);
  return [
    value,
    async (next) => {
      const mine = ++latest.current;
      const before = value;
      setValue(next);
      const result = await save(next);
      if (!result.ok && latest.current === mine) setValue(before);
    },
  ];
}

function CoachVoiceSettings({ profile }: { profile: UserProfile }) {
  const { updateProfile } = useAuth();
  const [voice, setVoice] = useSavedChoice<CoachVoice>(
    coachVoiceOf(profile.coachVoice),
    (coachVoice) => updateProfile({ coachVoice })
  );
  const [runs, setRuns] = useSavedChoice(
    profile.audioCues !== false,
    (audioCues) => updateProfile({ audioCues })
  );
  const [workouts, setWorkouts] = useSavedChoice(
    profile.liftCues === true,
    (liftCues) => updateProfile({ liftCues })
  );
  // Someone with no run in their week hears a lift.
  const noRuns =
    !!profile.weekSchedule &&
    !profile.weekSchedule.some((d) => d.type === "run" || d.type === "both");

  return (
    <>
      <section className="space-y-2">
        <SectionHeading size="compact" className="px-1">
          Voice
        </SectionHeading>
        <CoachPicker
          value={voice}
          onChange={(next) => void setVoice(next)}
          withPhone
          sample={
            noRuns
              ? liftSampleCue(resolveLiftUnit(profile.liftingWeightUnit))
              : undefined
          }
          className="overflow-hidden rounded-xl bg-card surface-flat"
        />
        <p className="px-1 text-xs text-muted-foreground">{AI_VOICES_LINE}</p>
      </section>
      <SettingsGroup
        title="When they speak"
        footer="A circuit starts with the voice on. Switch it off on its screen."
      >
        <SettingsRow
          label="Runs"
          description="Splits, pace and what’s next"
          trailing={
            <Toggle
              checked={runs}
              label="Coach on runs"
              onChange={() => {
                haptic("light");
                track("settings_toggle_changed", {
                  toggle: "run_cues",
                  value: !runs,
                });
                void setRuns(!runs);
              }}
            />
          }
        />
        <SettingsRow
          label="Workouts"
          description="Your next set, when your rest ends, new bests"
          trailing={
            <Toggle
              checked={workouts}
              label="Coach in workouts"
              onChange={() => {
                haptic("light");
                track("settings_toggle_changed", {
                  toggle: "lift_cues",
                  value: !workouts,
                });
                void setWorkouts(!workouts);
              }}
            />
          }
        />
      </SettingsGroup>
    </>
  );
}

export default function SettingsCoachVoice() {
  const { profile } = useAuth();
  if (!profile) return <SettingsSection title="Coach voice" />;
  return (
    <SettingsSection
      title="Coach voice"
      subtitle="Who talks you through a session"
      section="coach_voice"
    >
      <CoachVoiceSettings key={profile.uid} profile={profile} />
    </SettingsSection>
  );
}
