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
 * sore, no more running than the week before it, the two-week line and the
 * three-week question are Tropos heuristics.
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
import type {
  ProgramState,
  RunPlan,
  ScheduledRunDay,
} from "@/features/program/programTypes";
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

interface WeekBeforePause {
  runDays: ScheduledRunDay[];
  runPlan: RunPlan;
  easeSnapshot?: ProgramState["easeSnapshot"];
  /** The runs of a lighter week's own undo. */
  deloadRunDays?: ScheduledRunDay[];
}

export interface RunPause {
  kind: RunPauseKind;
  /** The day it was said, "YYYY-MM-DD". */
  since: string;
  /** The day the first was said, where this one took another's place with no
   *  "Better" between: no run since then was a hard one. */
  from?: string;
  /** The Monday of the week it was last asked about. */
  askedWeek: string;
  /** `sore`: the long run the plan gave last, its minutes at the person's
   *  own pace: none is longer than it until it is better. */
  long?: { km?: number; minutes?: number };
  /** `sore`: the most minutes its weeks hold, and the most one of their runs
   *  is: what they were running when it was said (`runningHeldAt`). */
  most?: { week: number; run: number };
  /** `sore` or `stopped`: whether someone is looking after a bone injury, once
   *  asked. */
  bone?: boolean;
  /** The day the runs came off, where they were off before what stands now:
   *  the weeks from then planned none (`runsOffInWeek`). */
  offFrom?: string;
  /** `ladder`: the stage, and the week it began. */
  stage?: number;
  stageStartedWeek?: string;
  /** The week as it stood when the first was said, until that week is built
   *  again: said by mistake and taken back the same day, it is put back
   *  (`takenBack`, `runPauseChange.ts`). */
  undo?: WeekBeforePause;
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

/** What says when the plan held no runs: the pause, and the stretches it
 *  has ended (`ProgramState.runsOff`). A programme is one. */
export interface OffRecord {
  runPlan?: { pause?: RunPause } | null;
  runsOff?: readonly OffSpell[];
}

/** Days the plan held no runs, `until` the first after them, and whether
 *  the lifts waited with them. */
interface OffSpell {
  from: string;
  until: string;
  lifts?: true;
}

/** The most stretches kept: a streak reads back no further than the ones
 *  that matter to it. */
const SPELLS_KEPT = 12;

/**
 * The programme with the runs off until `today` on its record, where its
 * pause had them off (`ProgramState.runsOff`). Kept on the programme and not
 * on the return: a starter goal's plan holds no return, and one who felt
 * worse the day after "Better" lost the first two weeks of it, and their
 * streak with them.
 */
export function withOffRecorded<T extends OffRecord>(
  state: T,
  today: string
): T {
  const pause = state.runPlan?.pause;
  if (!pause || !runsAreOff(pause) || pause.since >= today) return state;
  return {
    ...state,
    runsOff: [
      ...(state.runsOff ?? []),
      {
        from: pause.since,
        until: today,
        ...(liftsWait(pause) ? { lifts: true as const } : {}),
      },
    ].slice(-SPELLS_KEPT),
  };
}

/**
 * Whether the runs of the week starting `weekKey` are off, or were: a week
 * with no run days in it is one the plan emptied, not one not written yet.
 * Said of the weeks gone too, so a streak is not broken for the runs the
 * plan itself took off.
 */
export function runsOffInWeek(
  state: OffRecord | null | undefined,
  weekKey: string
): boolean {
  const weekOf = (day: string) => localWeekKey(parseLocalDate(day));
  const pause = state?.runPlan?.pause;
  if (pause && runsAreOff(pause) && weekKey >= weekOf(pause.since)) return true;
  return (state?.runsOff ?? []).some(
    ({ from, until }) => weekKey >= weekOf(from) && weekKey < weekOf(until)
  );
}

/** What the plan held off on `day`, by what was said then: the runs, and
 *  with an illness the lifts. A week turned well on the Thursday is off for
 *  the days before it and no longer. */
export function offOn(
  state: OffRecord | null | undefined,
  day: string
): { runs: boolean; lifts: boolean } {
  const pause = state?.runPlan?.pause;
  if (pause && runsAreOff(pause) && day >= pause.since)
    return { runs: true, lifts: liftsWait(pause) };
  const spell = (state?.runsOff ?? []).find(
    ({ from, until }) => day >= from && day < until
  );
  return { runs: !!spell, lifts: spell?.lifts === true };
}

/** Whether the lifts wait too: with an illness that reaches the whole body.
 *  The consensus the module cites is about training while ill, not running
 *  alone. They keep their order and are not offered until it is better. */
export const liftsWait = (
  pause: Pick<RunPause, "kind"> | null | undefined
): boolean => pause?.kind === "ill";

/** The usual layout with its run days taken out while the runs are off, and
 *  its lifting days with them where those wait too (`offOn`), for what
 *  reads the layout and not the plan's dates (a day's food, the
 *  training-day reminders). The same array otherwise. */
export function layoutWithRunsOff<
  T extends { type: "lift" | "run" | "both" | "rest" },
>(schedule: T[], off: { runs: boolean; lifts: boolean }): T[] {
  if (off.lifts) return schedule.map((day) => ({ ...day, type: "rest" }));
  if (!off.runs) return schedule;
  return schedule.map((day) =>
    day.type === "run"
      ? { ...day, type: "rest" as const }
      : day.type === "both"
        ? { ...day, type: "lift" as const }
        : day
  );
}

/** Weeks of it after which the bone question is asked, once. A Tropos
 *  heuristic. */
export const BONE_QUESTION_WEEKS = 3;

/** Weeks of something hurting after which the plan says to see someone
 *  first, and keeps a day between the runs. A Tropos heuristic. */
export const SORE_LONG_WEEKS = 2;

/** The day `weeks` weeks after the first thing said. */
const weeksInto = (pause: RunPause, weeks: number) =>
  localDateString(addLocalDays(parseLocalDate(pausedFrom(pause)), 7 * weeks));

/** Whether something has hurt for `SORE_LONG_WEEKS` by `day`, the runs eased
 *  and not off. */
export const soreForLong = (pause: RunPause, day: string): boolean =>
  pause.kind === "sore" && day >= weeksInto(pause, SORE_LONG_WEEKS);

/** Whether the bone question is due: three weeks into something hurting,
 *  the runs off or not, once. */
export function boneQuestionDue(pause: RunPause, today: string): boolean {
  return (
    (pause.kind === "stopped" || pause.kind === "sore") &&
    pause.bone === undefined &&
    today >= weeksInto(pause, BONE_QUESTION_WEEKS)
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
/** The same, on "I'm ill". */
export const ILL_WEEK_PATH = `/program?tab=run&${ADJUST_WEEK_PARAM}=ill`;

/* ─── The words ─────────────────────────────────────────────────── */

/** Said with either reason. */
export const GET_HELP_NOW =
  "Chest pain, fainting or trouble breathing: stop, and get medical help now.";

/** Shown wherever these are asked or answered, by what was said. The two
 *  weeks are a Tropos heuristic. */
export const PAUSE_SAFETY = {
  hurts: [
    "See a physio or a doctor if it hurts to walk, wakes you at night, or lasts more than two weeks.",
    GET_HELP_NOW,
  ],
  ill: [
    "See a doctor if you’re getting worse, or it lasts more than two weeks.",
    GET_HELP_NOW,
  ],
} as const;

/** The two things a person can say, and the answers each takes. */
export const PAUSE_REASONS = {
  hurts: {
    label: "Something hurts",
    hint: "Easy runs only, or no runs for now",
    note: "Your lifts don’t change. To plan them around what’s sore, use Injuries in your lift plan.",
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
        result: "Your runs come off from today, and come back when you say so.",
      },
    ],
  },
  ill: {
    label: "I’m ill",
    hint: "Short, easy runs, or none until you’re better",
    note: null,
    question: "How is it?",
    answers: [
      {
        kind: "cold",
        label: "A cold, nothing more",
        result: "Short, easy runs, and no faster ones.",
      },
      {
        kind: "ill",
        label: "Fever, chest symptoms, aches or a stomach bug",
        result:
          "Your runs come off and your lifts wait, until you say you’re better.",
      },
    ],
  },
} as const satisfies Record<
  string,
  {
    label: string;
    hint: string;
    /** What it leaves alone, where that is not plain. */
    note: string | null;
    question: string;
    answers: readonly { kind: RunPauseKind; label: string; result: string }[];
  }
>;
export type PauseReason = keyof typeof PAUSE_REASONS;

/** Which of the two a pause came from. */
export const pauseReasonOf = (pause: RunPause): PauseReason =>
  pause.kind === "ill" || pause.kind === "cold" ? "ill" : "hurts";

/** Over the weeks ahead while the runs are eased or off, which are worked out
 *  as if it were over by Monday (`asIfBetter`). */
export const AHEAD_WHILE_PAUSED =
  "This is the plan if you’re better by Monday. It changes with how long it takes.";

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
    title: "Rest until you’re better",
    body: "Your runs are off, and your lifts are kept for when you’re back.",
  },
  cold: {
    title: "Short, easy runs for now",
    body: "No faster runs until you say you’re better.",
  },
  ladder: {
    title: "Back to running, a step at a time",
    body: "Running and walking on alternate days, up to 30 minutes of running.",
  },
};

/** Where something has hurt for two weeks (`soreForLong`): who to see comes
 *  first. */
const SORE_FOR_LONG = {
  title: "See a physio or a doctor",
  body: "It’s hurt for two weeks or more. Your runs are easy, with a day between them, until you say it’s better.",
};

/** What the plan says of a pause on `day` ("YYYY-MM-DD"). */
export const pauseStatusOn = (pause: RunPause, day: string) =>
  soreForLong(pause, day) ? SORE_FOR_LONG : PAUSE_STATUS[pause.kind];

/** Asked once, three weeks into something hurting. */
export const BONE_QUESTION = {
  question: "Is a doctor or a physio looking after a bone injury?",
  yes: "Yes",
  no: "No",
  /** Shown after a yes, with the way on once they have agreed. */
  wait: "Start running again when they say so.",
  cleared: "Has your doctor or physio said you can run?",
  start: "Yes",
  notYet: "Not yet",
  /** Takes a yes back. */
  undo: "I don’t have a bone injury",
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
  /** The same day it was said, with none of its runs done. */
  takenBackResult: "Better puts this week back as it was.",
  /** The ladder ends by itself; this is the way off it. */
  ladderDone: "Back to my plan",
  ladderWorse: "It hurts to run",
  /** Asked before it: the plan's own runs have no walk breaks. */
  ladderAsk: "Have they said you can run without walk breaks?",
  ladderYes: "Yes, back to my plan",
  ladderNo: "Not yet",
} as const;

/** Said once a change has landed. */
export const PAUSE_SAVED = {
  eased: "Your runs are easier until you say it’s better.",
  /** Where the week was as easy as this already. */
  unchanged: "Your runs were easy already. They stay that way.",
  off: "Your runs are off until you say they’re back.",
  ladder: "Your runs start again with running and walking.",
  better: "Your runs are back, starting with an easy one.",
  /** Taken back the same day. */
  takenBack: "This week is back as it was.",
  same: "Nothing changes. Tropos asks again on Monday.",
} as const;

/** Said by the writer when a change can't be made. */
export const PAUSE_REFUSED = {
  noRuns:
    "Your runs couldn’t be read, and the way back is sized from them. Try again.",
  notNow: "Open your plan again, then try once more.",
  consent:
    "Tropos stores this only once you’ve agreed to health details being stored.",
} as const;
