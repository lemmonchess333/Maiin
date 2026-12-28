/**
 * The running and hybrid personas: running-evidence §6.5's people (A–D),
 * then the rest of the training-engine prompt's Phase 2 list. Race dates are
 * counted from the season's start, so a plan is the same length whatever day
 * the suite runs, and a benchmark is the race the runner's own VDOT runs.
 */
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { DEFAULT_START, type LiftPersona } from "./liftSeason";
import type { LifterSetup } from "./lifter";
import { raceTimeS } from "./runSeason";

/** `weeks` whole weeks and `days` days after the default start (a Monday):
 *  `fromStart(n, 6)` is a Sunday. */
const fromStart = (weeks: number, days = 0) =>
  localDateString(
    addLocalDays(parseLocalDate(DEFAULT_START), weeks * 7 + days)
  );

/** The race a runner at `vdot` runs over `distanceM`, as Settings takes it. */
const raceAt = (vdot: number, distanceM: number) => ({
  distanceM,
  timeS: Math.round(raceTimeS(vdot, distanceM, 0)),
});

/** The VDOT whose marathon, by the model's race day (`raceTimeS`, with its
 *  low-volume correction), takes `timeS` on `weeklyKm` a week. */
function vdotForMarathon(timeS: number, weeklyKm: number): number {
  let lo = 20;
  let hi = 85;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (raceTimeS(mid, 42195, weeklyKm) > timeS) lo = mid;
    else hi = mid;
  }
  return Math.round(((lo + hi) / 2) * 10) / 10;
}

/** Someone who doesn't lift: the plan has no lifting days. */
const NO_LIFTING = {
  lifter: { trainingAge: "novice", start1RM: {}, seedRir: 3 } as LifterSetup,
  sessionShare: 0,
  calibrates: false,
  tracked: [] as string[],
};

const RUNNING_ONLY = {
  trainingActivity: "running",
  primaryGoal: "running",
  daysPerWeek: 0,
} as const;

const BIG_FOUR = ["squat", "bench-press", "deadlift", "overhead-press"];

/** An intermediate who lifts alongside the running. */
const INTERMEDIATE_LIFTER: LifterSetup = {
  trainingAge: "intermediate",
  start1RM: {
    "bench-press": 80,
    squat: 100,
    deadlift: 130,
    "overhead-press": 50,
  },
  seedRir: 2,
};

const NOVICE_LIFTER: LifterSetup = {
  trainingAge: "novice",
  start1RM: {
    "bench-press": 50,
    squat: 60,
    deadlift: 80,
    "overhead-press": 32.5,
  },
  seedRir: 3,
};

/** A. Sedentary to a 5K in about ten weeks, three runs a week, starting on
 *  a Thursday. First 5K expected in 30–40 minutes; 10–25% injured over
 *  6–12 weeks; 27.3% finish Couch to 5K (§6.5). */
export const COUCH_TO_5K: LiftPersona = {
  name: "couch-to-5k",
  start: fromStart(0, 3),
  answers: {
    ...RUNNING_ONLY,
    runFrequency: "new",
    runMode: "race_prep",
    weeklyRunDays: 3,
    raceDistance: "5k",
    raceTargetDate: fromStart(10, 6),
    experience: "beginner",
  },
  nutrition: "recomp",
  ...NO_LIFTING,
  running: {
    runner: { vdot: 24, weeklyMinutes: 20, runningWeeks: 0 },
    runShare: 0.8,
  },
};

/** The same person, walking parts of every session and saying so (E1): the
 *  ladder waits on its first stage. */
export const COUCH_TO_5K_WALKER: LiftPersona = {
  ...COUCH_TO_5K,
  name: "couch-to-5k-walker",
  running: { ...COUCH_TO_5K.running!, ranAll: "some" },
};

/** C. A 3:45 marathoner after sub-3:30 in 16 weeks: +3.6 VDOT by the
 *  marathon's own equivalence, against a typical +1.5–3 (§6.5). The 3:45
 *  came on about 48 km a week, so their VDOT over shorter races is the one
 *  that runs 3:45 on that (`vdotForMarathon`). Entered the 3:45 and the
 *  goal. */
export const SUB_330: LiftPersona = {
  name: "sub-3-30",
  answers: {
    ...RUNNING_ONLY,
    runFrequency: "regular",
    runMode: "race_prep",
    weeklyRunDays: 5,
    raceDistance: "marathon",
    raceTargetDate: fromStart(15, 6),
    experience: "intermediate",
  },
  nutrition: "recomp",
  ...NO_LIFTING,
  running: {
    runner: {
      vdot: vdotForMarathon(13500, 48),
      weeklyMinutes: 280,
      runningWeeks: 200,
    },
    runShare: 0.92,
    benchmark: { distanceM: 42195, timeS: 13500 },
    goalTimeS: 12599,
  },
};

/** B4: the same runner with eleven weeks, one under a marathon's full plan,
 *  and a 24 km run behind them. Setup reads no runs, so their plan starts as
 *  the short one; the first tempo it gives them, on running the full plan
 *  would have had them at, puts it on the ordinary rules. */
export const FIT_SHORT_RUNWAY: LiftPersona = {
  ...SUB_330,
  name: "fit-short-runway",
  answers: { ...SUB_330.answers, raceTargetDate: fromStart(10, 6) },
  running: {
    ...SUB_330.running!,
    runner: { ...SUB_330.running!.runner, longestRunKm: 24 },
  },
};

/** B. A 50-minute 10K on 30 km a week, a first marathon in a year, lifting
 *  three days: VDOT +2 to +5 expected, a finish about 3:45–3:50 (§6.5). Its
 *  year crosses both of Auckland's changes of clocks. */
export const YEAR_OUT_MARATHON: LiftPersona = {
  name: "year-out-marathon",
  answers: {
    trainingActivity: "both",
    primaryGoal: "general",
    daysPerWeek: 3,
    experience: "intermediate",
    runFrequency: "regular",
    runMode: "race_prep",
    weeklyRunDays: 4,
    raceDistance: "marathon",
    raceTargetDate: fromStart(51, 6),
    raceLegTrim: true,
  },
  nutrition: "recomp",
  lifter: INTERMEDIATE_LIFTER,
  sessionShare: 0.85,
  calibrates: true,
  tracked: BIG_FOUR,
  runsFirst: true,
  running: {
    runner: { vdot: 40, weeklyMinutes: 195, runningWeeks: 150, lifts: true },
    runShare: 0.85,
    benchmark: { distanceM: 10000, timeS: 3000 },
    // C2: with the marathon's recovery behind them, a half twelve weeks on.
    newRace: { week: 57, distance: "half", inWeeks: 12 },
  },
};

/** C2: a runner who tells setup three hours a week and an hour's longest run,
 *  builds to a marathon on four runs, and once its four recovery weeks are
 *  done picks a half twelve weeks on. */
export const HALF_AFTER_MARATHON: LiftPersona = {
  name: "half-after-marathon",
  answers: {
    ...RUNNING_ONLY,
    runFrequency: "regular",
    runMode: "race_prep",
    weeklyRunDays: 4,
    raceDistance: "marathon",
    raceTargetDate: fromStart(17, 6),
    experience: "intermediate",
  },
  nutrition: "recomp",
  ...NO_LIFTING,
  running: {
    runner: {
      vdot: 42,
      weeklyMinutes: 180,
      runningWeeks: 150,
      longestRunKm: 11,
    },
    runShare: 0.9,
    benchmark: { distanceM: 10000, timeS: 2880 },
    newRace: { week: 23, distance: "half", inWeeks: 12 },
  },
};

/** D. A recreational runner off sick for six weeks in a 10K build: about
 *  −7% to −16% VO2max (§6.5); away from the app while ill. */
export const SICK_SIX_WEEKS: LiftPersona = {
  name: "sick-six-weeks",
  answers: {
    ...RUNNING_ONLY,
    runFrequency: "regular",
    runMode: "race_prep",
    weeklyRunDays: 4,
    raceDistance: "10k",
    raceTargetDate: fromStart(19, 6),
    experience: "intermediate",
  },
  nutrition: "recomp",
  ...NO_LIFTING,
  breaks: [6, 7, 8, 9, 10, 11],
  awayFromApp: true,
  running: {
    runner: { vdot: 44, weeklyMinutes: 220, runningWeeks: 150 },
    runShare: 0.9,
    benchmark: raceAt(44, 10000),
  },
};

/** A half marathon on three run days, a recreational runner on about 30 km
 *  a week who entered a 5K. */
export const HALF_ON_3_DAYS: LiftPersona = {
  name: "half-3-days",
  answers: {
    ...RUNNING_ONLY,
    runFrequency: "regular",
    runMode: "race_prep",
    weeklyRunDays: 3,
    raceDistance: "half",
    raceTargetDate: fromStart(13, 6),
    experience: "intermediate",
  },
  nutrition: "recomp",
  ...NO_LIFTING,
  running: {
    runner: { vdot: 42, weeklyMinutes: 175, runningWeeks: 100 },
    runShare: 0.9,
    benchmark: raceAt(42, 5000),
  },
};

/** "New to running" at setup's default of one run a week, with a marathon in
 *  twenty weeks (running-engine-audit §7 item 11). */
export const NEW_RUNNER_MARATHON: LiftPersona = {
  name: "new-runner-marathon",
  answers: {
    ...RUNNING_ONLY,
    runFrequency: "new",
    runMode: "race_prep",
    weeklyRunDays: 1,
    raceDistance: "marathon",
    raceTargetDate: fromStart(19, 6),
    experience: "beginner",
  },
  nutrition: "recomp",
  ...NO_LIFTING,
  running: {
    runner: { vdot: 30, weeklyMinutes: 40, runningWeeks: 4 },
    runShare: 0.85,
  },
};

/** Running with no plan for twenty weeks, three runs a week of their own. */
export const FREEFORM_RUNNER: LiftPersona = {
  name: "freeform-runner",
  answers: {
    ...RUNNING_ONLY,
    runFrequency: "regular",
    runMode: "freeform",
    weeklyRunDays: 0,
    experience: "intermediate",
  },
  nutrition: "recomp",
  ...NO_LIFTING,
  running: {
    // Their Sunday 75 minutes, at their easy pace.
    runner: {
      vdot: 38,
      weeklyMinutes: 150,
      runningWeeks: 80,
      longestRunKm: 11.4,
    },
    runShare: 1,
    freeRuns: [
      { day: 2, minutes: 40 },
      { day: 4, minutes: 40 },
      { day: 0, minutes: 75 },
    ],
  },
};

/** A regular runner on a plan with no race date (Run24 (3), deep dive D7):
 *  build to 10K, four runs a week, for twenty weeks. */
export const BUILD_10K_NO_DATE: LiftPersona = {
  name: "build-10k-no-date",
  answers: {
    ...RUNNING_ONLY,
    runFrequency: "regular",
    runMode: "freeform",
    rollingGoal: "build_10k",
    weeklyRunDays: 4,
    experience: "intermediate",
  },
  nutrition: "recomp",
  ...NO_LIFTING,
  running: {
    runner: {
      vdot: 40,
      weeklyMinutes: 140,
      runningWeeks: 60,
      longestRunKm: 9,
    },
    runShare: 1,
  },
};

/** A regular runner who wants to keep what they have (B7): Keep fit, four
 *  runs a week, on 105 minutes, for twenty-seven weeks. */
export const KEEP_FIT_REGULAR: LiftPersona = {
  name: "keep-fit-regular",
  answers: {
    ...RUNNING_ONLY,
    runFrequency: "regular",
    runMode: "freeform",
    rollingGoal: "keep_fit",
    weeklyRunDays: 4,
    experience: "intermediate",
  },
  nutrition: "recomp",
  ...NO_LIFTING,
  running: {
    runner: {
      vdot: 38,
      weeklyMinutes: 105,
      runningWeeks: 80,
      longestRunKm: 6.4,
    },
    runShare: 1,
  },
};

/** A hybrid on three lifts and four runs, a half in sixteen weeks: with the
 *  leg trim, and without. */
function hybrid34(trim: boolean): LiftPersona {
  return {
    name: trim ? "hybrid-3-4-trim" : "hybrid-3-4-no-trim",
    answers: {
      trainingActivity: "both",
      primaryGoal: "general",
      daysPerWeek: 3,
      experience: "intermediate",
      runFrequency: "regular",
      runMode: "race_prep",
      weeklyRunDays: 4,
      raceDistance: "half",
      raceTargetDate: fromStart(15, 6),
      raceLegTrim: trim,
    },
    nutrition: "recomp",
    lifter: INTERMEDIATE_LIFTER,
    sessionShare: 0.9,
    calibrates: true,
    tracked: BIG_FOUR,
    runsFirst: true,
    running: {
      runner: { vdot: 40, weeklyMinutes: 180, runningWeeks: 100, lifts: true },
      runShare: 0.9,
      benchmark: raceAt(40, 5000),
    },
  };
}

/** A hybrid on two lifts and three runs, a 10K in twelve weeks, lifting
 *  before running: with the leg trim, and without. */
function hybrid23(trim: boolean): LiftPersona {
  return {
    name: trim ? "hybrid-2-3-trim" : "hybrid-2-3-no-trim",
    answers: {
      trainingActivity: "both",
      primaryGoal: "general",
      daysPerWeek: 2,
      experience: "beginner",
      runFrequency: "occasional",
      runMode: "race_prep",
      weeklyRunDays: 3,
      raceDistance: "10k",
      raceTargetDate: fromStart(11, 6),
      raceLegTrim: trim,
    },
    nutrition: "recomp",
    lifter: NOVICE_LIFTER,
    sessionShare: 0.9,
    calibrates: false,
    tracked: BIG_FOUR,
    running: {
      runner: { vdot: 36, weeklyMinutes: 120, runningWeeks: 30, lifts: true },
      runShare: 0.85,
    },
  };
}

/** The owner, 1 November 2026: about 3 km a run, a couple of runs a week
 *  (2.85 km in 25 minutes that afternoon), and a marathon 25 weeks out set
 *  up that Sunday evening with every default: six run days, six lift days,
 *  no benchmark and no goal time. Setup now asks how much they run. */
export const OWNER_MARATHON: LiftPersona = {
  name: "owner-marathon",
  start: fromStart(0, 6),
  answers: {
    trainingActivity: "both",
    primaryGoal: "general",
    daysPerWeek: 6,
    experience: "intermediate",
    runFrequency: "occasional",
    runMode: "race_prep",
    weeklyRunDays: 6,
    raceDistance: "marathon",
    // A Saturday 174 days after the Sunday.
    raceTargetDate: fromStart(25, 5),
  },
  nutrition: "recomp",
  lifter: INTERMEDIATE_LIFTER,
  sessionShare: 0.85,
  calibrates: true,
  tracked: BIG_FOUR,
  runsFirst: true,
  running: {
    runner: {
      vdot: 28,
      weeklyMinutes: 50,
      runningWeeks: 20,
      longestRunKm: 3,
      lifts: true,
    },
    runShare: 0.85,
  },
};

/** C1: a runner of 63 on four runs a week, easy at about 8:22 /km, with a
 *  half in sixteen weeks. Their longest run lately is 10.8 km, 90 minutes,
 *  which is all they tell setup: no distance and no race. Read at the
 *  templates' 5:30 /km it was 16 km, 133 minutes of running. */
export const OLDER_HALF_RUNNER: LiftPersona = {
  name: "older-half-runner",
  answers: {
    ...RUNNING_ONLY,
    runFrequency: "regular",
    runMode: "race_prep",
    weeklyRunDays: 4,
    raceDistance: "half",
    raceTargetDate: fromStart(15, 6),
    experience: "intermediate",
  },
  nutrition: "recomp",
  ...NO_LIFTING,
  running: {
    runner: {
      vdot: 28,
      weeklyMinutes: 210,
      runningWeeks: 200,
      longestRunKm: 10.8,
    },
    runShare: 0.9,
  },
};

/** Run26 (2): a regular runner who lifts twice a week, on four runs and
 *  about 50 km a week, with a 50K over hills twenty weeks out: 1,500 m of
 *  climb, 30 m a km, so a trail plan with downhill running. Their longest
 *  run lately is 20 km. */
export const TRAIL_50K: LiftPersona = {
  name: "trail-50k",
  answers: {
    trainingActivity: "both",
    primaryGoal: "general",
    daysPerWeek: 2,
    experience: "intermediate",
    runFrequency: "regular",
    runMode: "race_prep",
    weeklyRunDays: 4,
    raceDistance: "50k",
    raceClimbM: 1500,
    raceTargetDate: fromStart(19, 5),
  },
  nutrition: "recomp",
  lifter: INTERMEDIATE_LIFTER,
  sessionShare: 0.85,
  calibrates: true,
  tracked: BIG_FOUR,
  running: {
    runner: {
      vdot: 42,
      weeklyMinutes: 300,
      runningWeeks: 150,
      longestRunKm: 20,
      lifts: true,
    },
    runShare: 0.9,
    benchmark: raceAt(42, 10000),
  },
};

/** Run26 (2): a road runner on five runs a week, about 60 km, with a flat
 *  100K twenty-four weeks out, so a rolling base comes before the 20-week
 *  block. Their longest run lately is 26 km. */
export const ROAD_100K: LiftPersona = {
  name: "road-100k",
  answers: {
    ...RUNNING_ONLY,
    runFrequency: "regular",
    runMode: "race_prep",
    weeklyRunDays: 5,
    raceDistance: "100k",
    raceTargetDate: fromStart(23, 5),
    experience: "advanced",
  },
  nutrition: "recomp",
  ...NO_LIFTING,
  running: {
    runner: {
      vdot: 47,
      weeklyMinutes: 330,
      runningWeeks: 260,
      longestRunKm: 26,
    },
    runShare: 0.9,
    benchmark: raceAt(47, 21097.5),
  },
};

export const HYBRID_3_4_TRIM = hybrid34(true);
export const HYBRID_3_4_NO_TRIM = hybrid34(false);
export const HYBRID_2_3_TRIM = hybrid23(true);
export const HYBRID_2_3_NO_TRIM = hybrid23(false);

/** Each persona, with the weeks its season runs: to its race, through the
 *  recovery after it (1–4 weeks by distance) and three weeks on, where the
 *  plan has to have let the race go. */
export const RUN_PERSONAS: readonly { persona: LiftPersona; weeks: number }[] =
  [
    { persona: COUCH_TO_5K, weeks: 15 },
    { persona: HALF_ON_3_DAYS, weeks: 20 },
    { persona: OLDER_HALF_RUNNER, weeks: 22 },
    { persona: SUB_330, weeks: 23 },
    { persona: FIT_SHORT_RUNWAY, weeks: 17 },
    { persona: SICK_SIX_WEEKS, weeks: 25 },
    { persona: NEW_RUNNER_MARATHON, weeks: 27 },
    { persona: FREEFORM_RUNNER, weeks: 20 },
    { persona: BUILD_10K_NO_DATE, weeks: 20 },
    { persona: KEEP_FIT_REGULAR, weeks: 27 },
    { persona: YEAR_OUT_MARATHON, weeks: 72 },
    { persona: HALF_AFTER_MARATHON, weeks: 38 },
    { persona: HYBRID_3_4_TRIM, weeks: 22 },
    { persona: HYBRID_3_4_NO_TRIM, weeks: 22 },
    { persona: HYBRID_2_3_TRIM, weeks: 17 },
    { persona: HYBRID_2_3_NO_TRIM, weeks: 17 },
    { persona: OWNER_MARATHON, weeks: 33 },
  ];

/** Run26 (2): the ultra and trail personas, each through its race, its
 *  recovery weeks (4 after a 50K, 5 after a 100K) and the week after. */
export const ULTRA_PERSONAS: readonly {
  persona: LiftPersona;
  weeks: number;
}[] = [
  { persona: TRAIL_50K, weeks: 25 },
  { persona: ROAD_100K, weeks: 30 },
];
