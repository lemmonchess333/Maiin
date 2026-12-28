import { useIsPresent } from "framer-motion";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  elapsedSecondsSince,
  useElapsedSeconds,
} from "@/hooks/useElapsedSeconds";
import { adjustedRestTarget, restEnd, type RestNextSet } from "@/lib/liftRest";
import { haptic } from "@/lib/haptic";
import {
  restNotificationDelaySeconds,
  scheduleRestEndNotification,
  cancelRestEndNotification,
} from "@/lib/restTimerNotification";
import { formatClock } from "@/utils/formatters";
import { showRestOutside } from "@/lib/restOutside";
import { playRestChime, unlockRestAudio } from "@/lib/restAudio";
import { saveCueSound } from "@/lib/coachPlayer";
import type { CoachVoice } from "@/lib/coachVoice";
import CompactRestTimer from "./CompactRestTimer";

/** The coach, when they are on: what they say as the rest ends. */
export interface RestCoach {
  voice: CoachVoice;
  /** "Set 2. 8 reps." */
  line: string;
  say: (line: string) => void;
}

/** One mounted instance per rest. Timer ticks and extensions stay inside
 * this row; only starting/ending a rest updates the workout editor.
 *
 * A screen reader hears the rest begin ("Rest, 1:30") and end ("Rest
 * over"), and nothing in between: the countdown is plain text that ticks
 * every second, and the end is otherwise a buzz and a chime. The words go
 * to the session's live region through `onAnnounce`, since a region that
 * arrives with the card, its words already in it, is often not read at
 * all. A rest that goes takes its words with it.
 *
 * With the coach on, the end is their line for the next set in place of the
 * chime; and with the phone locked, the notification that covers the end
 * plays the same line. */
export default function WorkoutRestTimer({
  startedAt,
  initialTarget,
  onRestart,
  exerciseName,
  next,
  onStop,
  onTargetChange,
  onAnnounce,
  coach,
  pausedAt,
  onToggle,
  title,
  onUndo,
  saved,
  onEdit,
  expandOnStart,
}: {
  startedAt: number;
  pausedAt?: number;
  title?: string;
  onToggle?: () => void;
  onUndo?: () => void;
  onEdit?: () => void;
  expandOnStart?: boolean;
  saved?: { name: string; exercise: string; load: string };
  initialTarget: number;
  exerciseName?: string;
  /** The set the rest leads to, named under the countdown. */
  next?: RestNextSet;
  onStop: () => void;
  onRestart?: (duration: number) => void;
  onTargetChange?: (nextTarget: number) => void;
  onAnnounce?: (words: string) => void;
  coach?: RestCoach;
}) {
  const present = useIsPresent();
  const elapsed = useElapsedSeconds(startedAt);
  const seconds =
    pausedAt === undefined ? elapsed : elapsedSecondsSince(startedAt, pausedAt);
  const [target, setTarget] = useState(initialTarget);
  const [syncedInitialTarget, setSyncedInitialTarget] = useState(initialTarget);
  if (initialTarget !== syncedInitialTarget) {
    setSyncedInitialTarget(initialTarget);
    setTarget(initialTarget);
  }
  const chimeFired = useRef(false);
  // Retain the last useful duration if subtracting 15 seconds ended the rest.
  const repeatDuration = useRef(initialTarget);
  useEffect(() => {
    if (target > seconds) repeatDuration.current = target;
  }, [target, seconds]);
  const lastCountdownSec = useRef<number | null>(null);

  const announce = useEffectEvent((words: string) => onAnnounce?.(words));
  const describeRest = useEffectEvent(() => {
    const remaining = target - seconds;
    if (remaining > 0)
      announce(
        `${pausedAt === undefined ? "Rest" : "Rest paused"}, ${formatClock(remaining)}`
      );
  });
  useEffect(() => {
    if (!present) return;
    describeRest();
    return () => announce("");
  }, [startedAt, pausedAt, present]);

  /* The line is kept as a sound before it is needed: once the phone locks
     there is no time left to make it. */
  const lineSound = useRef<string | null>(null);
  const coachVoice = coach?.voice;
  const coachLine = coach?.line;
  useEffect(() => {
    lineSound.current = null;
    if (!coachLine || !coachVoice || coachVoice === "phone") return;
    let current = true;
    void saveCueSound(coachVoice, coachLine).then((sound) => {
      if (current) lineSound.current = sound;
    });
    return () => {
      current = false;
    };
  }, [coachVoice, coachLine]);

  const soundEnd = useEffectEvent(() => {
    if (coach) coach.say(coach.line);
    else playRestChime();
  });

  useEffect(() => {
    if (!present || pausedAt !== undefined) {
      void cancelRestEndNotification();
      return;
    }
    const onVisibility = () => {
      if (document.hidden) {
        const delay = restNotificationDelaySeconds({
          isResting: true,
          elapsedSeconds: elapsedSecondsSince(startedAt),
          targetSeconds: target,
          chimeFired: chimeFired.current,
        });
        if (delay !== null)
          void scheduleRestEndNotification(
            delay,
            exerciseName,
            lineSound.current
          );
      } else {
        void cancelRestEndNotification();
        // A rest that ended while the app was away has said so already,
        // on the lock screen or in the tab's title: coming back to it
        // does not sound it again.
        if (!chimeFired.current && elapsedSecondsSince(startedAt) >= target) {
          chimeFired.current = true;
          announce("Rest over");
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      void cancelRestEndNotification();
    };
  }, [startedAt, target, exerciseName, pausedAt, present]);

  // The rest outside the app: the tab's title, and the lock screen.
  useEffect(
    () =>
      present ? showRestOutside({ startedAt, target, pausedAt }) : undefined,
    [startedAt, target, pausedAt, present]
  );

  useEffect(() => {
    if (!present || pausedAt !== undefined) return;
    const remaining = target - seconds;
    if (remaining > 0 && chimeFired.current) {
      chimeFired.current = false;
    }
    if (remaining > 3) {
      lastCountdownSec.current = null;
    }
    if (
      remaining >= 1 &&
      remaining <= 3 &&
      !document.hidden &&
      !chimeFired.current &&
      lastCountdownSec.current !== remaining
    ) {
      lastCountdownSec.current = remaining;
      haptic("tick");
    }
    if (seconds >= target && !chimeFired.current) {
      chimeFired.current = true;
      haptic("restOver");
      soundEnd();
      announce("Rest over");
    }
  }, [seconds, target, pausedAt, present]);

  const extend = (extra: number) => {
    unlockRestAudio();
    const now = Date.now();
    const elapsed = elapsedSecondsSince(startedAt, pausedAt ?? now);
    // Re-arm an expired rest, without carrying its extension to the next.
    if (extra > 0 && elapsed >= target) chimeFired.current = false;
    const nextTarget = adjustedRestTarget(
      { startedAt, target, pausedAt },
      extra,
      now
    );
    if (nextTarget - elapsed > 3) lastCountdownSec.current = null;
    setTarget(nextTarget);
    onTargetChange?.(nextTarget);
  };
  return (
    <CompactRestTimer
      endsAt={restEnd({ startedAt, target })}
      onRestart={
        onRestart &&
        (() => {
          unlockRestAudio();
          chimeFired.current = false;
          lastCountdownSec.current = null;
          onRestart(repeatDuration.current);
        })
      }
      title={title}
      saved={saved}
      onUndo={onUndo}
      onEdit={onEdit}
      expandOnStart={expandOnStart}
      onToggle={onToggle}
      paused={pausedAt !== undefined}
      seconds={seconds}
      target={target}
      next={next}
      onStop={onStop}
      onExtend={extend}
    />
  );
}
