import { useRef, useState } from "react";
import CoachPicker, { AI_VOICES_LINE } from "@/components/run/CoachPicker";
import { Toggle } from "@/components/ui/Toggle";
import { coachVoiceOf, type CoachVoice } from "@/lib/coachVoice";
import { haptic } from "@/lib/haptic";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";

/**
 * Voice cues for runs, on Run plan: whether a run starts with the spoken
 * announcements on, and who says them, on a run and in a circuit. The run's
 * own setup can still switch them off for one run.
 *
 * It was the third control on Settings → Workouts, beside the two rest
 * timer controls, which are on Lift plan now (Trim1 call 7).
 */
export default function VoiceCuesPref({
  profile,
  updateProfile,
}: {
  profile: UserProfile;
  updateProfile: (data: Partial<UserProfile>) => Promise<UpdateProfileResult>;
}) {
  const [audioCues, setAudioCues] = useState(profile.audioCues ?? true);
  const latestRef = useRef(0);
  const [voice, setVoice] = useState(() => coachVoiceOf(profile.coachVoice));
  const latestVoiceRef = useRef(0);

  async function chooseVoice(next: CoachVoice) {
    const mine = ++latestVoiceRef.current;
    const prev = voice;
    setVoice(next);
    const result = await updateProfile({ coachVoice: next });
    if (!result.ok && latestVoiceRef.current === mine) setVoice(prev);
  }

  /* The control drops under its label once the label would be narrower
     than 8em, as the rest timer's rows do. */
  return (
    <div className="overflow-hidden rounded-2xl bg-card border border-border/40 surface-flat dark:border-transparent">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-[14px] py-3">
        <div className="min-w-[min(100%,8em)] flex-1">
          <p className="text-sm font-medium text-foreground">Audio cues</p>
          <p className="text-xs text-muted-foreground">
            Voice announcements during runs
          </p>
        </div>
        <Toggle
          className="ml-auto"
          checked={audioCues}
          label="Toggle audio cues"
          onChange={async () => {
            haptic("light");
            const mine = ++latestRef.current;
            const prev = audioCues;
            const next = !audioCues;
            setAudioCues(next);
            const result = await updateProfile({ audioCues: next });
            if (!result.ok && latestRef.current === mine) setAudioCues(prev);
          }}
        />
      </div>
      <CoachPicker
        value={voice}
        onChange={chooseVoice}
        withPhone
        className="border-t border-border/40"
      />
      <p className="border-t border-border/40 px-[14px] py-3 text-xs text-muted-foreground">
        They call your circuits too. {AI_VOICES_LINE}
      </p>
    </div>
  );
}
