/**
 * "Something hurts" and "I'm ill" (D2): what the person can say on Train's
 * Adjust this week, what each answer makes of the runs, and when the plan
 * asks again. The state lives on the run plan (`RunPlan.pause`) until the
 * person says it is better.
 *
 * Before this, "I'm not feeling 100%" trimmed 6 to 13% off a week and kept
 * the strides and a 24 km long run, and nobody could say that something
 * hurt.
 *
 * Tropos does not name what is wrong, say what to do about it, or say how
 * long it takes. It eases the runs or takes them off, and points at the
 * people who can help (`PAUSE_SAFETY`).
 *
 * WHERE THE RULES COME FROM. Rest while an illness reaches the whole body
 * (fever, chest symptoms, aches, a stomach bug), then back a step at a time:
 * the IOC's 2022 consensus on acute respiratory illness in athletes, doi
 * 10.1136/bjsports-2022-105759 (consensus, not a trial). Run and walk on
 * alternate days once someone looking after a bone injury has agreed to it:
 * George 2024, doi 10.1007/s40279-024-02051-y (level IV evidence). The
 * half-length runs with a cold, the long run two rungs down with something
 * sore, the two-week line and the three-week question are Tropos
 * heuristics, and wait on a clinician's read before launch
 * (docs/qa/launch-list.md).
 *
 * A HEALTH DETAIL. The answer is stored only for an account that has agreed
 * to health details being stored (`hasCurrentHealthConsent`), only on the
 * owner's own programme, and "Better" takes it off. Analytics says that a
 * week was changed and never which of these was the reason
 * (docs/data-model.md).
 *
 * Pure: the week these make is `pausedWeek` (`returnWeek.ts`), and the
 * writes are `runPauseChange.ts`.
 */
import type { RunningBefore } from "@/types/run";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";

/**
 *   - `sore`     something hurts and easy running is fine: easy runs only,
 *                and a shorter long run;
 *   - `stopped`  it hurts to run: the runs are off;
 *   - `ill`      an illness that reaches the whole body: the runs are off;
 *   - `cold`     a cold and nothing more: easy runs at half the length;
 *   - `ladder`   back after a bone injury someone is looking after: run and
 *                walk on alternate days, the starter goal's stages.
 */
export type RunPauseKind = "sore" | "stopped" | "ill" | "cold" | "ladder";

export interface RunPause {
  kind: RunPauseKind;
  /** The day it was said, "YYYY-MM-DD". */
  since: string;
  /** The day the first was said, where this one took another's place with no
   *  "Better" between: no run since then was a hard one. */
  from?: string;
  /** The Monday of the week it was last asked about. */
  askedWeek: string;
  /** `sore`: the most the long run may be, two rungs under the highest when
   *  it was said, held until it is better. */
  long?: { km?: number; minutes?: number };
  /** `stopped`: whether someone is looking after a bone injury, once
   *  asked. */
  bone?: boolean;
  /** The day the runs came off, where they were off before what stands now:
   *  the weeks from then planned none (`runsOffInWeek`). */
  offFrom?: string;
  /** `ladder`: the stage, and the week it began. */
  stage?: number;
  stageStartedWeek?: string;
  /** `ladder`: what they were running before the runs came off, which the
   *  plan climbs back to after the last stage. The runs read by then are the
   *  ladder's own. */
  before?: RunningBefore;
}

/** Whether a pause takes the runs off altogether. */
export const runsAreOff = (
  pause: Pick<RunPause, "kind"> | null | undefined
): boolean => pause?.kind === "stopped" || pause?.kind === "ill";

/** The day the plan's own runs stopped, whatever has been said since. */
export const pausedFrom = (pause: RunPause): string =>
  pause.from ?? pause.since;

/** The day the runs came off and stayed off until `pause` was changed or
 *  ended, or null where they never did. */
export const runsOffFrom = (pause: RunPause): string | null =>
  pause.offFrom ?? (runsAreOff(pause) ? pause.since : null);

/**
 * Whether the runs of the week starting `weekKey` are off, or were: a week
 * with no run days in it is one the plan emptied, not one not written yet.
 * Said of the weeks gone too, once the runs are back
 * (`ComingBack.offFrom`), so a streak is not broken for the runs the plan
 * itself took off.
 */
export function runsOffInWeek(
  runPlan:
    | { pause?: RunPause; comingBack?: { back: string; offFrom?: string } }
    | null
    | undefined,
  weekKey: string
): boolean {
  const weekOf = (day: string) => localWeekKey(parseLocalDate(day));
  const pause = runPlan?.pause;
  const from = pause ? runsOffFrom(pause) : runPlan?.comingBack?.offFrom;
  if (!from || weekKey < weekOf(from)) return false;
  if (pause) return runsAreOff(pause) || weekKey < weekOf(pause.since);
  return weekKey < weekOf(runPlan!.comingBack!.back);
}

/** The usual layout with its run days taken out while the runs are off, for
 *  what reads the layout and not the plan's dates (a day's food, the
 *  training-day reminders). The same array otherwise. */
export function layoutWithRunsOff<
  T extends { type: "lift" | "run" | "both" | "rest" },
>(schedule: T[], off: boolean): T[] {
  if (!off) return schedule;
  return schedule.map((day) =>
    day.type === "run"
      ? { ...day, type: "rest" as const }
      : day.type === "both"
        ? { ...day, type: "lift" as const }
        : day
  );
}

/** Weeks off after which the bone question is asked, once. A Tropos
 *  heuristic. */
export const BONE_QUESTION_WEEKS = 3;

/** Whether the bone question is due: three weeks into a stop, once. */
export function boneQuestionDue(pause: RunPause, today: string): boolean {
  return (
    pause.kind === "stopped" &&
    pause.bone === undefined &&
    today >=
      localDateString(
        addLocalDays(parseLocalDate(pause.since), BONE_QUESTION_WEEKS * 7)
      )
  );
}

/** Whether to ask how it is: once a week, from the Monday after it was said
 *  or last asked. */
export const pauseQuestionDue = (pause: RunPause, today: string): boolean =>
  localWeekKey(parseLocalDate(today)) > pause.askedWeek;

/** Opens the Adjust this week sheet on Train's Run tab, where the weekly
 *  question is answered. */
export const ADJUST_WEEK_PARAM = "adjust";
export const ADJUST_WEEK_PATH = `/program?tab=run&${ADJUST_WEEK_PARAM}=1`;

/* ─── The words ─────────────────────────────────────────────────── */

/** Shown wherever these are asked or answered. The two weeks are a Tropos
 *  heuristic. */
export const PAUSE_SAFETY = [
  "See a physio or a doctor if it hurts to walk, wakes you at night, or lasts more than two weeks.",
  "Chest pain, fainting or trouble breathing: stop, and get medical help now.",
] as const;

/** The two things a person can say, and the answers each takes. */
export const PAUSE_REASONS = {
  hurts: {
    label: "Something hurts",
    hint: "Easy runs only, or no runs for now",
    question: "Does it hurt to run?",
    answers: [
      {
        kind: "sore",
        label: "Easy running is fine",
        result:
          "Every run is easy, with no strides, hills or time trials, and the long run is shorter.",
      },
      {
        kind: "stopped",
        label: "It hurts to run",
        result:
          "Your runs come off from today. Running comes back when you say so.",
      },
    ],
  },
  ill: {
    label: "I’m ill",
    hint: "Shorter runs, or no runs until you’re better",
    question: "How is it?",
    answers: [
      {
        kind: "cold",
        label: "A cold, nothing more",
        result: "Easy runs at half the length, and no faster runs.",
      },
      {
        kind: "ill",
        label: "Fever, chest symptoms, aches or a stomach bug",
        result: "Your runs come off until you say you’re better.",
      },
    ],
  },
} as const satisfies Record<
  string,
  {
    label: string;
    hint: string;
    question: string;
    answers: readonly { kind: RunPauseKind; label: string; result: string }[];
  }
>;
export type PauseReason = keyof typeof PAUSE_REASONS;

/** Which of the two a pause came from. */
export const pauseReasonOf = (pause: RunPause): PauseReason =>
  pause.kind === "ill" || pause.kind === "cold" ? "ill" : "hurts";

/** What the plan is doing about it, on Home and at the top of the sheet. */
export const PAUSE_STATUS: Record<
  RunPauseKind,
  { title: string; body: string }
> = {
  sore: {
    title: "Easy running for now",
    body: "No strides, hills or time trials, and a shorter long run, until you say it’s better.",
  },
  stopped: {
    title: "Your runs are off",
    body: "Running comes back when you say so.",
  },
  ill: {
    title: "Your runs are off",
    body: "They come back when you say you’re better.",
  },
  cold: {
    title: "Short, easy runs for now",
    body: "Half the length, and no faster runs, until you say you’re better.",
  },
  ladder: {
    title: "Back to running, a step at a time",
    body: "Running and walking on alternate days, up to 30 minutes of running.",
  },
};

/** Asked once, three weeks into a stop. */
export const BONE_QUESTION = {
  question: "Is a doctor or a physio looking after a bone injury?",
  yes: "Yes",
  no: "No",
  /** Shown after a yes, with the way on once they have agreed. */
  wait: "Start running again when they say so.",
  start: "They say I can run",
} as const;

/** The weekly question, and what each answer does. */
export const PAUSE_CHECK = {
  question: "How is it?",
  better: "Better",
  worse: "Worse",
  /** The same, by whether the runs are off. */
  same: "The same",
  notYet: "Not yet",
  /** What Better does, said before it is tapped. */
  betterResult:
    "Better starts with an easy run, then builds back to your plan. The longer your runs were off, the longer it takes.",
  /** The ladder ends by itself; this is the way off it. */
  ladderDone: "Back to my plan",
  ladderWorse: "It hurts to run",
} as const;

/** Said once a change has landed. */
export const PAUSE_SAVED = {
  eased: "Your runs are easier until you say it’s better.",
  off: "Your runs are off until you say they’re back.",
  ladder: "Your runs start again with running and walking.",
  better: "Your runs are back, starting with an easy one.",
  same: "Nothing changes. Tropos asks again on Monday.",
} as const;

/** Said by the writer when a change can't be made. */
export const PAUSE_REFUSED = {
  noRuns:
    "Your runs couldn’t be read, and the easy week is sized from them. Try again.",
  notNow: "Open your plan again, then try once more.",
  consent:
    "Tropos stores this only once you’ve agreed to health details being stored.",
} as const;
