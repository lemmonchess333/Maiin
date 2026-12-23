import { useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import Button from "@/components/ui/Button";
import CoachPicker, { AI_VOICES_LINE } from "@/components/run/CoachPicker";
import { DEFAULT_COACH, type CoachVoice } from "@/lib/coachVoice";

/**
 * Asked once, by the first session that would have a coach: a run with voice
 * cues on, as it is about to start, or a workout, as they are switched on.
 * The button is the answer; closing the sheet leaves the run not started (or
 * the coach off) and nothing chosen, so it asks again next time.
 */
export default function CoachVoiceSheet({
  open,
  onStart,
  onDismiss,
  inWorkout = false,
  sample,
}: {
  open: boolean;
  onStart: (voice: CoachVoice) => void;
  onDismiss: () => void;
  inWorkout?: boolean;
  /** What the play buttons say, a run's split unless given. */
  sample?: string;
}) {
  const [voice, setVoice] = useState<CoachVoice>(DEFAULT_COACH);
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onDismiss();
      }}
      title="Who’s coaching you?"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-4 space-y-4">
        <CoachPicker
          value={voice}
          onChange={setVoice}
          sample={sample}
          className="overflow-hidden rounded-2xl bg-card surface-flat"
        />
        <p className="text-sm text-muted-foreground leading-relaxed">
          {AI_VOICES_LINE} Change yours any time in Settings, under Coach voice.
        </p>
        {inWorkout ? (
          <Button variant="neutral" fullWidth onClick={() => onStart(voice)}>
            Turn on
          </Button>
        ) : (
          <Button variant="sport" fullWidth onClick={() => onStart(voice)}>
            Start run
          </Button>
        )}
      </div>
    </BottomSheet>
  );
}
