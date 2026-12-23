import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useAudioCues } from "@/hooks/useAudioCues";
import { useWakeLock } from "@/hooks/useWakeLock";
import {
  NEW_BEST_CUE,
  setCue,
  setUpCue,
  workoutDoneCue,
  type CuedSet,
} from "@/features/program/liftCues";
import { useAuth } from "@/lib/auth";
import { coachCanSay, loadCoach, stopVoices } from "@/lib/coachPlayer";
import {
  chosenCoachVoice,
  coachVoiceOf,
  type CoachVoice,
} from "@/lib/coachVoice";
import { unlockRestAudio } from "@/lib/restAudio";
import type { RestCoach } from "@/components/workout/WorkoutRestTimer";

/**
 * The coach in a workout: whether they are on, who they are, and when they
 * speak. What they say is `liftCues.ts`.
 *
 * Off until the person says yes, since a gym is full of people and a voice
 * out of the phone is a surprise. `users/{uid}.liftCues` holds the answer
 * (absent = not asked). The first rest asks (`offered`), the button in the
 * workout's header switches it either way, and Settings › Coach voice has
 * the same switch. Someone with no coach picked yet picks one first
 * (`choosing`).
 */
export function useWorkoutCoach({
  next,
  resting,
  finished,
}: {
  /** The set the person is on, or resting before. */
  next: CuedSet | null;
  resting: boolean;
  finished: boolean;
}) {
  const { profile, updateProfile } = useAuth();
  /* What was tapped here, ahead of the profile catching up. */
  const [picked, setPicked] = useState<{
    on: boolean;
    voice: CoachVoice | null;
  } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const on = picked?.on ?? profile?.liftCues === true;
  const chosen = picked?.voice ?? chosenCoachVoice(profile?.coachVoice);
  const voice = coachVoiceOf(chosen);
  const { prime, speak } = useAudioCues(on, "off", { voice });
  const canSay = (sentence: string) =>
    voice === "phone" || coachCanSay(voice, sentence);

  /* The screen stays awake while a rest runs with the coach on: asleep, the
     app cannot say that it is over. A phone locked by hand is covered by the
     rest's notification, which plays the same line. */
  const { request: keepAwake, release: letSleep } = useWakeLock({
    onNative: true,
  });
  useEffect(() => {
    if (on && resting) void keepAwake();
    else void letSleep();
  }, [on, resting, keepAwake, letSleep]);

  /* Switched on, they say the set in hand: that they are there, and how
     they sound. */
  const introduce = useRef(false);
  const sayNext = useEffectEvent(() => {
    const line = next && setUpCue(null, next, canSay);
    if (line) speak(line);
  });
  useEffect(() => {
    if (!on || !introduce.current) return;
    introduce.current = false;
    let here = true;
    void (voice === "phone" ? Promise.resolve() : loadCoach(voice)).then(() => {
      if (here) sayNext();
    });
    return () => {
      here = false;
    };
  }, [on, voice]);

  // The finish, after a new best on the last set. Two lines, by the day.
  const sayDone = useEffectEvent(() => {
    if (on) speak(workoutDoneCue(new Date().getDate()));
  });
  useEffect(() => {
    if (finished) sayDone();
  }, [finished]);

  // Leaving the workout ends the line being said.
  const spoke = useRef(false);
  useEffect(() => {
    if (on) spoke.current = true;
  }, [on]);
  useEffect(
    () => () => {
      if (spoke.current) stopVoices();
    },
    []
  );

  /** Runs in the tap itself: a browser lets a page speak only from one. */
  const turnOn = (as: CoachVoice | null) => {
    prime();
    introduce.current = true;
    setChoosing(false);
    setPicked({ on: true, voice: as ?? chosen });
    void updateProfile({ liftCues: true, ...(as ? { coachVoice: as } : {}) });
  };
  const turnOff = () => {
    // The chime is back at the end of a rest, and needs a tap of its own.
    unlockRestAudio();
    if (on) stopVoices();
    setPicked({ on: false, voice: chosen });
    void updateProfile({ liftCues: false });
  };
  const start = () => (chosen ? turnOn(null) : setChoosing(true));

  return {
    on,
    /** The first rest asks, until it is answered. */
    offered: !!profile && profile.liftCues == null && picked === null,
    /** "Who's coaching you?" is up. */
    choosing,
    choose: (as: CoachVoice) => turnOn(as),
    dismissChoice: () => setChoosing(false),
    accept: start,
    decline: turnOff,
    toggle: () => (on ? turnOff() : start()),
    /** A set was logged: the new best, then what to set up next. */
    logged: ({
      best,
      done,
      then,
    }: {
      best: boolean;
      done: CuedSet | null;
      then: CuedSet | null;
    }) => {
      if (!on) return;
      prime();
      if (best) speak(NEW_BEST_CUE, { interrupt: true });
      const line = then && setUpCue(done, then, canSay);
      if (line) speak(line, { interrupt: !best });
    },
    /** What the rest timer says as it ends, or undefined for the chime. */
    rest:
      on && next
        ? ({
            voice,
            line: setCue(next, canSay),
            say: speak,
          } satisfies RestCoach)
        : undefined,
    say: on ? speak : undefined,
  };
}
