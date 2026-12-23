import { useCallback, useEffect, useRef, useState } from "react";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { loadCoach, playCue, stopVoices } from "@/lib/coachPlayer";
import { coachSampleCue, type CoachVoice } from "@/lib/coachVoice";
import { speakAsPhone } from "@/lib/phoneVoice";
import { isNativePlatform } from "@/lib/platform";
import { unlockSpeech } from "@/lib/speechUnlock";
import { toast } from "@/lib/toast";

/** About how long the phone's voice takes over the sample; it does not say. */
const PHONE_SAMPLE_SECONDS = 5;

/**
 * Plays a voice's sample line, one voice at a time. `playing` is the voice
 * being heard; a second tap on it, another voice, or leaving stops it. The
 * line is a run's unless the caller has a better one.
 */
export function useVoicePreview(sample?: string): {
  playing: CoachVoice | null;
  toggle: (voice: CoachVoice) => void;
} {
  const unit = useDistanceUnit();
  const [playing, setPlaying] = useState<CoachVoice | null>(null);
  const current = useRef<CoachVoice | null>(null);
  const turn = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const say = useCallback((voice: CoachVoice | null) => {
    current.current = voice;
    setPlaying(voice);
  }, []);

  const toggle = useCallback(
    (voice: CoachVoice) => {
      const mine = ++turn.current;
      const wasPlaying = current.current;
      if (timer.current) clearTimeout(timer.current);
      // In the tap itself, before anything awaits: a browser asks for that.
      if (!isNativePlatform()) unlockSpeech();
      if (wasPlaying) stopVoices();
      if (wasPlaying === voice) {
        say(null);
        return;
      }
      say(voice);
      void (async () => {
        const line = sample ?? coachSampleCue(unit);
        let seconds = PHONE_SAMPLE_SECONDS;
        if (voice === "phone") {
          speakAsPhone(line, { interrupt: true });
        } else {
          await loadCoach(voice);
          if (turn.current !== mine) return;
          seconds = await playCue(voice, line, { interrupt: true });
        }
        if (turn.current !== mine) return;
        if (seconds === 0) {
          say(null);
          toast.error("That voice didn’t play. Check your connection.");
          return;
        }
        timer.current = setTimeout(() => say(null), seconds * 1000);
      })();
    },
    [say, unit, sample]
  );

  useEffect(
    () => () => {
      turn.current++;
      if (timer.current) clearTimeout(timer.current);
      if (current.current) stopVoices();
    },
    []
  );

  return { playing, toggle };
}
