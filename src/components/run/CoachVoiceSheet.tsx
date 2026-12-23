import { useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import Button from "@/components/ui/Button";
import CoachPicker, { AI_VOICES_LINE } from "@/components/run/CoachPicker";
import { DEFAULT_COACH, type CoachVoice } from "@/lib/coachVoice";

/**
 * Asked once, when a first run with voice cues on is about to start: who
 * should call it. Starting the run is the answer; closing the sheet leaves
 * the run not started and nothing chosen, so it asks again next time.
 */
export default function CoachVoiceSheet({
  open,
  onStart,
  onDismiss,
}: {
  open: boolean;
  onStart: (voice: CoachVoice) => void;
  onDismiss: () => void;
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
          className="overflow-hidden rounded-2xl bg-card surface-flat"
        />
        <p className="text-sm text-muted-foreground leading-relaxed">
          {AI_VOICES_LINE} Change yours any time in Settings, under Run plan.
        </p>
        <Button variant="sport" fullWidth onClick={() => onStart(voice)}>
          Start run
        </Button>
      </div>
    </BottomSheet>
  );
}
