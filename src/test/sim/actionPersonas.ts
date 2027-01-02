/**
 * People who use the app's buttons besides Start (training-engine prompt,
 * Phase 2: "the person's actions … as the commands the app sends"). Each is
 * one of the lifting or running personas tapping one thing more, so its
 * trace reads against theirs: Skip, a swap kept and one not, Train's
 * Replace exercise, "Easier today" on dumbbells and on a light barbell, a
 * lighter week taken after a bad one (alone and with a race plan), and a
 * runner who moves the long run to Sunday, skips the runs they miss and
 * says "Not now" to falling behind, and one who says a week is crowded.
 */
import {
  DUMBBELL_BEGINNER,
  INTERMEDIATE_MAN,
  INTERMEDIATE_WOMAN,
  LIGHT_TRAINER,
  NOVICE_MAN,
  NOVICE_WOMAN,
} from "./liftPersonas";
import type { LiftPersona } from "./liftSeason";
import {
  HALF_ON_3_DAYS,
  HYBRID_3_4_TRIM,
  SICK_SIX_WEEKS,
  TRAIL_50K,
} from "./runPersonas";

/** The light trainer, tapping "Skip this lift" on each lift day they
 *  don't train, where the light trainer leaves the session to wait. */
export const LIGHT_TRAINER_SKIPS: LiftPersona = {
  ...LIGHT_TRAINER,
  name: "light-trainer-skips",
  actions: { skipsLifts: 1 },
};

/** A sore shoulder from week 3: dumbbells in the barbell bench's place,
 *  kept in the plan at Finish. The plan already has a dumbbell bench as an
 *  accessory, so the kept swap makes it two slots. */
export const SWAPS_AND_KEEPS: LiftPersona = {
  ...INTERMEDIATE_MAN,
  name: "swaps-bench-keeps",
  actions: {
    swap: {
      fromWeek: 3,
      exerciseId: "bench-press",
      replacementId: "db-bench",
      keep: true,
    },
  },
  tracked: [...INTERMEDIATE_MAN.tracked, "db-bench"],
};

/** No rack free from week 5: the leg press for today in the squat's place,
 *  every session, never kept, and "Keep my plan" when Finish asks after
 *  three running. */
export const SWAPS_FOR_TODAY: LiftPersona = {
  ...INTERMEDIATE_WOMAN,
  name: "swaps-squat-today",
  actions: {
    swap: {
      fromWeek: 5,
      exerciseId: "squat",
      replacementId: "leg-press",
      keep: false,
    },
  },
  tracked: [...INTERMEDIATE_WOMAN.tracked, "leg-press"],
};

/** The same, and "Change my plan" when Finish asks after three running: the
 *  leg press is the plan's from then on. */
export const SWAPS_THEN_CHANGES: LiftPersona = {
  ...SWAPS_FOR_TODAY,
  name: "swaps-squat-changes-plan",
  actions: {
    swap: { ...SWAPS_FOR_TODAY.actions!.swap!, changesPlan: true },
  },
};

/** Train's "Replace exercise" in week 2: a seated cable row for the
 *  barbell row. */
export const REPLACES_ROW: LiftPersona = {
  ...NOVICE_MAN,
  name: "replaces-row",
  actions: {
    replace: {
      week: 2,
      exerciseId: "barbell-row",
      replacementId: "seated-row",
    },
  },
  tracked: [...NOVICE_MAN.tracked, "seated-row"],
};

/** "Easier today" on about a third of the sessions, on dumbbells… */
export const DUMBBELL_EASIER_DAYS: LiftPersona = {
  ...DUMBBELL_BEGINNER,
  name: "dumbbell-easier-days",
  actions: { easierToday: 0.3 },
};

/** …and on a barbell plan whose lightest lifts sit at the bar. */
export const BARBELL_EASIER_DAYS: LiftPersona = {
  ...NOVICE_WOMAN,
  name: "barbell-easier-days",
  actions: { easierToday: 0.3 },
};

/** A lighter week from Train's menu after a week with three misses or
 *  lowered lifts, where the menu offers one. */
export const LIGHTER_AFTER_MISSES: LiftPersona = {
  ...INTERMEDIATE_MAN,
  name: "lighter-after-misses",
  actions: { lighterWeekAfterMisses: 3 },
};

/** The same, as a hybrid on a race plan: the lighter week eases the
 *  week's runs a rung too. */
export const HYBRID_LIGHTER_WEEK: LiftPersona = {
  ...HYBRID_3_4_TRIM,
  name: "hybrid-lighter-week",
  actions: { lighterWeekAfterMisses: 2 },
};

/** The half marathoner on three days who wants the long run on Sunday,
 *  skips half the runs they miss, and says "Not now" to falling behind.
 *  They miss week 8, in the build, so the Monday check has a week to flag:
 *  until the race plan waited for its race to end (F6), its only flags
 *  came after race day. Half, not all: a week whose missed runs were all
 *  skipped is not flagged (D3). */
export const HALF_MOVES_LONG_RUN: LiftPersona = {
  ...HALF_ON_3_DAYS,
  name: "half-moves-long-run",
  breaks: [8],
  actions: { longRunOn: 0, skipsRuns: 0.5, dismissesFellBehind: true },
};

/** D4: the same runner, whose Sunday goes four times in the build. They do
 *  the long run on the Monday after, or miss it. */
export const HALF_LONG_RUN_ON_MONDAY: LiftPersona = {
  ...HALF_MOVES_LONG_RUN,
  name: "half-long-run-on-monday",
  actions: {
    ...HALF_MOVES_LONG_RUN.actions,
    sundaysOut: { weeks: [3, 5, 10, 12], onMonday: true },
  },
};
/** The same Sundays, for someone who also lifts three full-body days: the
 *  session on the Monday works the legs whichever it is, so its leg lifts
 *  are at half weight beside the long run (H3's STATUS of 1 January 2027). */
export const HYBRID_LONG_RUN_ON_MONDAY: LiftPersona = {
  ...HYBRID_3_4_TRIM,
  name: "hybrid-long-run-on-monday",
  actions: { sundaysOut: { weeks: [3, 5, 10, 12], onMonday: true } },
};
export const HALF_MISSES_SUNDAYS: LiftPersona = {
  ...HALF_LONG_RUN_ON_MONDAY,
  name: "half-misses-sundays",
  actions: {
    ...HALF_MOVES_LONG_RUN.actions,
    sundaysOut: { weeks: [3, 5, 10, 12], onMonday: false },
  },
};

/** The half marathoner on five days, with a week in three, from the third,
 *  that only two runs fit in (D1). They say so, and run the two the week
 *  keeps. */
export const HALF_CROWDED_WEEKS: LiftPersona = {
  ...HALF_ON_3_DAYS,
  name: "half-crowded-weeks",
  answers: { ...HALF_ON_3_DAYS.answers, weeklyRunDays: 5 },
  running: {
    ...HALF_ON_3_DAYS.running!,
    runner: { vdot: 42, weeklyMinutes: 240, runningWeeks: 100 },
    runShare: 1,
  },
  actions: { crowdedWeeks: { weeks: [3, 6, 9, 12], runs: 2 } },
};

/** The same person and the same weeks, skipping any three runs instead. */
export const HALF_SKIPS_AT_RANDOM: LiftPersona = {
  ...HALF_CROWDED_WEEKS,
  name: "half-skips-at-random",
  actions: {
    crowdedWeeks: { weeks: [3, 6, 9, 12], runs: 2, atRandom: true },
  },
};

/** D2: the half marathoner on five days whose knee is sore from week 7.
 *  They say so on the Monday, easy running being fine, answer "the same"
 *  for two weeks and "Better" on the third. */
export const SORE_KNEE_HALF: LiftPersona = {
  ...HALF_CROWDED_WEEKS,
  name: "sore-knee-half",
  actions: { pauses: { week: 7, kind: "sore", weeks: 3 } },
};

/** The same person, saying nothing: the plan as it stood. */
export const SILENT_KNEE_HALF: LiftPersona = {
  ...HALF_CROWDED_WEEKS,
  name: "silent-knee-half",
  actions: {},
};

/** D2: the runner off sick for six weeks, who still opens the app: said on
 *  the first Monday, and better on the seventh; and the same six weeks with
 *  nothing said. */
export const ILL_SIX_WEEKS_TOLD: LiftPersona = {
  ...SICK_SIX_WEEKS,
  name: "ill-six-weeks-told",
  awayFromApp: false,
  actions: { pauses: { week: 6, kind: "ill", weeks: 6 } },
};
export const ILL_SIX_WEEKS_SILENT: LiftPersona = {
  ...ILL_SIX_WEEKS_TOLD,
  name: "ill-six-weeks-silent",
  actions: {},
};

/** The 50K runner whose foot is mending as the taper starts: on the run and
 *  walk from week 17, still on it when race week comes, which they sit out.
 *  The plan lets the race go, and goes on without one. */
export const LADDER_50K: LiftPersona = {
  ...TRAIL_50K,
  name: "ladder-50k",
  breaks: [20],
  actions: { pauses: { week: 17, kind: "ladder", weeks: 9 } },
};

export const ACTION_PERSONAS: readonly {
  persona: LiftPersona;
  weeks: number;
}[] = [
  { persona: LIGHT_TRAINER_SKIPS, weeks: 26 },
  { persona: SWAPS_AND_KEEPS, weeks: 26 },
  { persona: SWAPS_FOR_TODAY, weeks: 26 },
  { persona: SWAPS_THEN_CHANGES, weeks: 26 },
  { persona: REPLACES_ROW, weeks: 26 },
  { persona: DUMBBELL_EASIER_DAYS, weeks: 26 },
  { persona: BARBELL_EASIER_DAYS, weeks: 26 },
  { persona: LIGHTER_AFTER_MISSES, weeks: 26 },
  { persona: HYBRID_LIGHTER_WEEK, weeks: 22 },
  { persona: HALF_MOVES_LONG_RUN, weeks: 20 },
  { persona: HALF_LONG_RUN_ON_MONDAY, weeks: 20 },
  { persona: HYBRID_LONG_RUN_ON_MONDAY, weeks: 22 },
  { persona: HALF_CROWDED_WEEKS, weeks: 20 },
  { persona: SORE_KNEE_HALF, weeks: 20 },
  { persona: LADDER_50K, weeks: 26 },
];
