/**
 * A season of lifting through the app's own code, one simulated day at a
 * time, in the order the app runs it (training-engine prompt, Phase 2):
 *
 *   setup builds the plan (`buildOnboardingPlan`) → the loader reads it
 *   back (`normalizeProgramState`, `migrateProgramState`) → each morning
 *   the weekly rollover (`rollRunWeeks`, then `rollLiftWeeks`, again on what
 *   was saved, until neither moves) → Home's card (`todaySession`, on the
 *   week laid out, `layOutWeek`) → the
 *   session Train opens (`sessionPrescription`, with Train's baseline and
 *   completion context) → the rows the workout screen starts from
 *   (`buildInitialSetLogs`, `startingSetRows` from the last saved sets) →
 *   the virtual lifter → Finish (`toCompletionSetLogs`,
 *   `toSessionProgression`, the save's check, `applySessionProgression`,
 *   `markDayDone`) → the saved workout (`liftWorkoutExercises`), which the
 *   next session's starting rows read.
 *
 * Only the person is simulated. Everything the plan does is the app's code,
 * called as the app calls it; where the app does something inline in a
 * component, the step is written out here and named as such.
 *
 * Along the way it checks what the app's own rules promise (`Rule`): every
 * loaded lift on its equipment's weights, above nothing and no lighter than
 * the bar; Home's card naming Train's next session (ADR-0002); each session
 * inside the length the person chose; each week starting from the plan's
 * own sets (a lighter week's half, the first week back's one fewer,
 * otherwise all of them); the week number moving only after a week that
 * was trained; and every change to a lift's numbers one the rules sheet
 * allows (`unexplainedChange`).
 *
 * Deterministic: the clock is pinned at local noon on each simulated day,
 * days are counted with the app's local date helpers, exercise ids come from
 * a sequential source, and the person draws from one seeded PRNG.
 *
 * A suite that imports this must stub Firebase, as `liftCompletion.test.ts`
 * does (`vi.mock("firebase/firestore")` and `vi.mock("@/lib/firebase", …)`):
 * `liftWorkoutExercises` lives in a module that opens Firebase at import.
 */
import { vi } from "vitest";
import { epley1RMExact } from "@/lib/analytics";
import { getDeviceTimezone } from "@/lib/captureTimezone";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { getExerciseById, isBodyweightExerciseId } from "@/lib/exercises";
import { liftWorkoutExercises, liftWorkoutId } from "@/lib/liftCompletion";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { todaySession, type TodaySession } from "@/lib/todaySession";
import { layOutWeek, nextPlanLiftIndex } from "@/lib/layOutWeek";
import {
  isLiftBesideCarried,
  withLegsBesideCarried,
} from "@/features/program/carriedLifts";
import { lighterAfterCarry, longRunOffer } from "@/features/program/carriedRun";
import type { SavedRun } from "@/lib/savedRuns";
import {
  isRunDayComplete,
  type ClaimState,
} from "@/lib/scheduledRunCompletion";
import {
  markDayDone,
  workoutCompletionDayIdentity,
} from "@/lib/workoutCompletion";
import type { WorkoutExercise } from "@/lib/savedWorkouts";
import { legFreeDays } from "@/features/program/afterRace";
import { estimateSessionMinutes } from "@/features/program/expressSession";
import { planEasyPace, runMinutesAtPace } from "@/features/program/planShape";
import {
  lastSetsByExercise,
  lastSetsBySlot,
} from "@/features/program/lastSets";
import {
  storeSessionProgression,
  type SavedProgrammeCompletion,
} from "@/lib/workoutCompletion";
import { assessTrainingReturn } from "@/features/program/trainingReturn";
import {
  automaticStepUp,
  loadGridFor,
  loweredLoad,
  lowerWithinKit,
  MISSES_BEFORE_LOWERING,
  type LoadGrid,
} from "@/features/program/loadSteps";
import { migrateProgramState } from "@/features/program/migrations";
import { easeBackIn } from "@/features/program/programEngine";
import {
  deloadIsThisWeeks,
  deloadWeekKey,
  easeWeekKey,
} from "@/features/program/reductionWeek";
import {
  normalizeProgramState,
  setInstanceIdSource,
  type Goal,
  type ProgramExercise,
  type ProgramState,
  type RaceDistance,
} from "@/features/program/programTypes";
import {
  applySessionProgression,
  sessionPrescription,
  toSessionProgression,
} from "@/features/program/sessionCompletion";
import {
  FIT_TOLERANCE,
  sessionMinutesFor,
} from "@/features/program/sessionFit";
import { followedWeight } from "@/features/program/sessionSets";
import { startingSetRows } from "@/features/program/setStartValues";
import {
  BAR_KG,
  buildInitialSetLogs,
  toCompletionSetLogs,
} from "@/features/program/warmupRamp";
import {
  EASING_BACK_WEEKS,
  lighterWeeksScheduled,
} from "@/features/program/weekPrescription";
import { getPhaseForWeek } from "@/features/program/runPlanTiming";
import { isLowerBodyDay } from "@/features/program/easierToday";
import { getScheduledRunStatus } from "@/lib/scheduledRunStatus";
import {
  RACE_LET_GO,
  rebuiltOnReturn,
  rollLiftWeeks,
  rollRunWeeks,
} from "@/features/program/weekRollover";
import { raceWeekNeedsBuilding } from "@/features/program/programMaintenance";
import type { DatedRun, LayoffClass } from "@/features/program/layoffDetection";
import { sequentialInstanceIds } from "@/test/instanceIds";
import { mulberry32 } from "@/test/prng";
import {
  BASE_VARIANT,
  VirtualLifter,
  type LifterSetup,
  type LifterVariant,
} from "./lifter";
import type { RunnerVariant } from "./runner";
import {
  plannedRunMinutes,
  runKmOf,
  runTypeOf,
  RunSide,
  runnerStartingPoint,
  setupRecentRace,
  type RunHabits,
  type RunRecord,
} from "./runSeason";
import type { RunningBaseline } from "@/features/program/runningBaseline";
import { trainingBands } from "@/lib/runPaces";
import type { RunPauseKind } from "@/lib/runPause";
import {
  betterPlan,
  pausedPlan,
  stillPaused,
} from "@/features/program/runPauseChange";
import { keepsEasyFirst } from "@/features/program/crowdedRunWeeks";
import { crowdedWeekLine, planCrowdedWeek } from "@/lib/crowdedWeek";
import { planDeloadWeek } from "@/lib/planDeloadWeek";
import { resolveRunMoveOptions, canRescheduleRun } from "@/lib/runReschedule";
import { buildEasierSession } from "@/features/program/easierToday";
import { workoutDayPrecondition } from "@/features/program/programCommandPrecondition";
import { relaidBeforeRace } from "@/features/program/beforeRace";
import { raceRestSkips } from "@/features/program/raceRest";
import { swappedForToday } from "@/features/program/sessionSwap";
import { answerSwaps, finishSwaps } from "@/features/program/swapRuns";
import {
  loadContextFrom,
  weightAfterExerciseSwap,
} from "@/features/program/startingLoads";
import { isLighterForTheDay, planWeightOf } from "@/features/program/fullLoad";
import {
  replacementLoads,
  standInLoads,
} from "@/features/program/standInLoads";
import { lighterWeekAllowed } from "@/features/program/weekPrescription";
import { CommandSender } from "./commands";

/** A person, as the simulator puts them through the plan. */
export interface LiftPersona {
  name: string;
  /** Their answers at setup, over a default 25–34-year-old's. */
  answers: Partial<OnboardingDraft>;
  nutrition: Goal;
  lifter: LifterSetup;
  /** Share of the sessions Home offers that they start. */
  sessionShare: number;
  /** They load their known working weight (2 in reserve) the first time
   *  each of the plan's slots shows a lift, where it is heavier than the
   *  plan's number. */
  calibrates: boolean;
  /** They pick up the next weight when the plan's rep target has
   *  stretched past its range waiting for them to (Lift4 (6)). */
  picksUpHeavier?: boolean;
  /** Simulated weeks (1-based) with no training at all. */
  breaks?: readonly number[];
  /** They don't open the app in a break week, so the rollover catches the
   *  plan up when they come back. */
  awayFromApp?: boolean;
  /** Home's welcome back after a break: "Ease back in" when true, "Keep
   *  my old weights" when false. */
  easesBackIn?: boolean;
  /** The season's first day, a Monday. */
  start?: string;
  /** Exercise ids the weekly record follows. */
  tracked: readonly string[];
  /** How they run, for someone who does. */
  running?: RunHabits;
  /** They run before they lift on a day with both. */
  runsFirst?: boolean;
  /** What they tap besides Start. */
  actions?: PersonActions;
}

/**
 * The person's taps besides Start, each as the app carries it out: a
 * programme command through the server's reducer (`commands.ts`), or the
 * workout screen's own choice where the app keeps it on the phone.
 */
export interface PersonActions {
  /** "Skip this lift" on this share of the lift days they don't train
   *  (Home's day sheet; `skipWorkoutDay`). */
  skipsLifts?: number;
  /** "Easier today" for this share of the sessions they start
   *  (`buildEasierSession`; the plan moves at Finish). */
  easierToday?: number;
  /** "Swap for today" from an exercise's menu in every session from this
   *  week on that has the lift, and Finish's answer about keeping it.
   *  `changesPlan` is the answer once it has been made three sessions
   *  running (`swapRuns.ts`): "Change my plan", or without it "Keep my
   *  plan". */
  swap?: {
    fromWeek: number;
    exerciseId: string;
    replacementId: string;
    keep: boolean;
    changesPlan?: boolean;
  };
  /** Train's "Replace exercise" in the plan in this week
   *  (`replaceExercise`). */
  replace?: { week: number; exerciseId: string; replacementId: string };
  /** "Take a lighter week" from Train's menu, where it offers one, after a
   *  week with this many misses or lowered lifts (`applyDeloadWeek`). */
  lighterWeekAfterMisses?: number;
  /** "Skip this run" on this share of the planned runs Home offers that
   *  they don't go out for (`transitionRunDay`). */
  skipsRuns?: number;
  /** In these weeks only this many runs fit. They tell "My week is crowded"
   *  on the Monday (`applyCrowdedWeek`), or, `atRandom`, skip as many runs
   *  without saying so, any of them (`transitionRunDay`). */
  crowdedWeeks?: {
    weeks: readonly number[];
    runs: number;
    atRandom?: boolean;
  };
  /** "Something hurts" or "I'm ill" on this week's Monday, answered the
   *  same each Monday until they say it is better, this many weeks on
   *  (`pausedPlan`, `betterPlan`). */
  pauses?: { week: number; kind: RunPauseKind; weeks: number };
  /** They move each week's long run to this weekday (0 = Sunday) where the
   *  move sheet allows it (`moveRunDay`). */
  longRunOn?: number;
  /** D4: in these weeks their Sunday goes, and the long run on it. They do
   *  it on the Monday after where the app offers it, saying so on the
   *  Sunday ("Tomorrow") and on the Monday by turns (`carryRunToMonday`);
   *  or they miss it. */
  sundaysOut?: { weeks: readonly number[]; onMonday: boolean };
  /** "Not now" on the fell-behind sheet (`dismissFellBehindPrompt`). */
  dismissesFellBehind?: boolean;
  /** Start on Train, on this share of the days Home's card offers no lift
   *  to start (a rest day, a run day, a lift day already done): the next
   *  lift, done on a day the plan did not give it. */
  liftsOnOtherDays?: number;
  /** A session outside the plan, an empty workout or a routine, saved on
   *  this share of the days they train or not (it moves no plan). */
  outsidePlan?: number;
}

export interface SeasonOptions {
  weeks: number;
  seed: number;
  variant?: LifterVariant;
  runnerVariant?: RunnerVariant;
  /** Overrides the persona's start. */
  start?: string;
  /** An alternative plan measured against the one the app builds
   *  (decisions.md's "Measuring" questions): applied to the plan setup
   *  makes and again after each day's rollover, so the weeks the app
   *  builds later get it too. It must leave a plan it already changed as
   *  it is. */
  planVariant?: PlanVariant;
  /** A progression rule the app doesn't have, for a measured comparison
   *  (decisions.md L4): applied at Finish to each lift the session trained,
   *  after the app's own rules moved it. */
  progressionVariant?: ProgressionVariant;
  /** A9 measured (decisions.md L18): a leg miss after a hard run counts in
   *  full, as it did before Lift4 (7) halved it. */
  hardRunMissCountsFull?: boolean;
  /** The running starting point setup is given (R5), over the one the
   *  persona's own running gives (`runnerStartingPoint`); null for none,
   *  as someone who left it blank, or as every plan before R5. */
  runningStart?: RunningBaseline | null;
  /** Home's inputs each day the app is opened, after the rollover: the plan,
   *  the profile and the recent runs it reads. For a test of something Home
   *  works out from them each visit (Run24 (11)'s race check); it changes
   *  nothing. */
  observeHome?: (home: {
    date: string;
    state: ProgramState;
    profile: UserProfile;
    recentRuns: readonly DatedRun[] | null;
    /** The layoff the rollover was given (`useProgram`'s `recentLayoff`). */
    recentLayoff: LayoffClass;
  }) => void;
  /** The plan and the saved sessions twice each day the app is opened: in
   *  the morning, with Home's card, after the rollover and the app's own
   *  skips and before any training; and in the evening, after it. For a
   *  test of what a screen lays out from them (TrainWk1's `layOutWeek`);
   *  it changes nothing. */
  observeDay?: (day: ObservedDay) => void;
}

/** What `observeDay` sees. */
export interface ObservedDay {
  moment: "morning" | "evening";
  date: string;
  state: ProgramState;
  profile: UserProfile;
  /** The saved lift sessions, each one's id and day. */
  workouts: readonly { id: string; date: string }[];
  runs: readonly SavedRun[];
  claimMap: Map<string, ClaimState>;
  /** Home's card in the morning. */
  card: TodaySession | null;
}

/** A plan the app doesn't build, for a measured comparison. `start`
 *  begins a season's copy of it, which may remember what it has seen (the
 *  build's long run, say) from one day to the next. After each day's
 *  rollover it is given the profile as the app holds it then (the runner's
 *  benchmark, week schedule and race), which a run-plan variant reads as
 *  the generator does; on the plan setup makes there is none yet. */
export interface PlanVariant {
  name: string;
  start: () => (
    state: ProgramState,
    date: string,
    profile?: UserProfile
  ) => ProgramState;
}

/**
 * A progression rule the app doesn't have, for a measured comparison. At
 * Finish, once the app's own rules have moved each lift the session
 * trained (and the rules check has held the app's code to its sheet), the
 * alternative says where each one goes instead; a swapped slot is left as
 * the app left it. `start` begins a season's copy, which may remember what
 * it has seen. The session's outcome (`LiftOutcome`) is read off the plan
 * as the alternative leaves it.
 */
export interface ProgressionVariant {
  name: string;
  start: () => (lift: LiftAtFinish) => ProgramExercise;
}

/** One lift at Finish, as a progression variant sees it. */
export interface LiftAtFinish {
  date: string;
  /** The slot as the session found it, and as the app's rules left it. */
  before: ProgramExercise;
  after: ProgramExercise;
  /** The weight the app followed (`followedWeight`), and the reps of each
   *  set done at it. */
  lifted: number;
  reps: number[];
  /** Light by design: a lighter week's session, or an easier one, where
   *  the app moves a weight up only and says nothing else (Lift4 (8)). */
  lighter: boolean;
  smallPlates: boolean;
  /** The whole plan after the app's rules, for a rule that reads the
   *  lift's other slots. */
  plan: ProgramState;
}

/** What a session did to a lift's numbers, read off the plan before and
 *  after it. */
export type LiftOutcome =
  "own weight" | "step" | "reps" | "hold" | "miss" | "lowered";

/** One lift in one session, as done. */
export interface LiftDone {
  exerciseId: string;
  /** The plan's slot (`instanceId`): the same exercise can fill two. */
  slot: string;
  movementCategory?: string;
  /** The plan's weight, and the weight the app follows from the session:
   *  the one most working sets were done at (`followedWeight`). */
  planned: number;
  weight: number;
  targetReps: number;
  /** Each working set's weight and reps. */
  weights: number[];
  reps: number[];
  /** True reps in reserve at the end of each working set. */
  rir: number[];
  /** Working sets finished. */
  setsDone: number;
  /** The person's true 1RM that day, before noise and fatigue. */
  trueMax: number | null;
  /** The app's estimate from the best set logged (Epley). */
  loggedMax: number;
  outcome: LiftOutcome;
}

export interface SessionDone {
  date: string;
  dayIndex: number;
  dayName: string;
  weekNumber: number;
  phase: string;
  /** The app's estimate of the session's length. */
  minutes: number;
  /** A long or hard run in the 24 hours before it (Lift4 (14)). */
  afterHardRun?: boolean;
  lifts: LiftDone[];
}

/** The plan's numbers for a lift: its heaviest prescription that week. */
export interface Prescription {
  weight: number;
  reps: number;
  sets: number;
}

/** A week of the run plan: what it set, and what Home counted. */
export interface RunWeekPlan {
  week: number;
  weekStart: string;
  /** The plan's week, phase and length. */
  planWeek: number | null;
  totalWeeks: number | null;
  phase: string | null;
  /** The week is the plan's lead-in, before its first week. */
  leadIn: boolean;
  /** Each planned run as weekday:template, in date order. */
  planned: string[];
  /** Their dates, in the same order. */
  plannedDates: string[];
  /** The plan's own minutes for the week, as the plan's shape draws them
   *  (`runMinutesAtPace` at `planEasyPace`, the pace the plan sizes its
   *  distances at): the trace's "plan N min". */
  planMinutes: number;
  /** The minutes the plan's runs take this runner, at their own easy pace
   *  (`plannedRunMinutes`), which the coaching checks weigh; then its long
   *  run, km and minutes, and its quality sessions (tempo, intervals). */
  plannedMinutes: number;
  longKm: number;
  longMinutes: number;
  quality: number;
  /** Planned runs Home's card offered as today's. */
  offered: number;
  /** Planned runs Home counted, by a run or a mark by hand. */
  counted: number;
  /** The runner's state at the week's end. */
  trueVdot: number;
  fitnessMinutes: number;
}

export interface WeekDone {
  /** 1-based simulated week. */
  week: number;
  weekStart: string;
  weekNumber: number;
  phase: string;
  offered: number;
  done: number;
  trueMax: Record<string, number | null>;
  plan: Record<string, Prescription | null>;
  /** The race's lifting week (Lift4 (10)), when the plan marks one. */
  raceWeek?: ProgramState["raceWeek"];
}

/** The rules of the app's own code a season is checked against. */
export type Rule =
  /** A plan number that is not a number: weight, sets or reps. */
  | "bad-number"
  /** A loaded lift at 0 kg. */
  | "no-load"
  /** A weight the lift's equipment doesn't come in (`loadSteps.ts`). */
  | "off-grid"
  /** A barbell lift lighter than the bar (`BAR_KG`). */
  | "below-bar"
  /** Normalising the plan a second time changes it. */
  | "normalise"
  /** Home's card and Train's next session differ (ADR-0002). */
  | "home-train"
  /** A session estimated past the length the person chose (Lift4 (5)). */
  | "over-time"
  /** A week that doesn't start from the plan's own sets (`advanceWeek`). */
  | "week-sets"
  /** A lighter week's stash left after it. */
  | "stash"
  /** The week number moved after an untrained week, or held after a
   *  trained one. */
  | "week-number"
  /** A session finished the day it started that the save refused. */
  | "not-landed"
  /** A lift's numbers changed in a way the rules sheet doesn't allow
   *  (`liftRules.ts`). */
  | "unexplained"
  /** A planned run dated before the plan was made. */
  | "before-plan"
  /** A planned run after race day, outside recovery. */
  | "after-race"
  /** Race day, and Home's card shows no run. */
  | "race-day-card"
  /** A run planned for today, not a race, that Home's card doesn't show:
   *  runs are pinned to their dates (ADR-0002). */
  | "run-day-card"
  /** The run summary calls a tempo slow whose tempo pace the runner
   *  held. */
  | "verdict-slow"
  /** A planned run done on its day that Home doesn't count. */
  | "not-counted"
  /** Two weeks after race day the plan is still preparing for it. */
  | "race-unresolved"
  /** After the rollover, this week's race runs need building again. */
  | "race-week-stale"
  /** The race's lifting weeks out of place (Lift4 (10)): the two weeks
   *  before race week, race week and the week after lighter; race week one
   *  session, none from two days out; the leg trim through the build on a
   *  yes at setup, and never on a no. */
  | "race-weeks"
  /** The server refused a command the app sent, for the person or on its
   *  own: a button that fails when tapped. */
  | "refused"
  /** A command's result the server's transaction can't store. */
  | "unstorable"
  /** A weight the workout screen sets out that the lift's equipment doesn't
   *  come in, or a barbell lift under the bar. */
  | "session-off-grid";

export interface RuleFailure {
  rule: Rule;
  /** The date or week it happened. */
  at: string;
  detail: string;
}

export interface Season {
  persona: string;
  seed: number;
  variant: string;
  /** The session length the plan was fitted to. */
  sessionMinutes: number;
  sessions: SessionDone[];
  weeks: WeekDone[];
  events: string[];
  /** Every break of a rule of the app's own code. */
  failures: RuleFailure[];
  /** Every run, in order. */
  runs: RunRecord[];
  /** The plan's runs for each simulated week, as Home counted them. */
  runWeeks: RunWeekPlan[];
}

/** A failure as a line a test prints: who, which seed and model, when. */
export const describeFailure = (season: Season, f: RuleFailure) =>
  `${season.persona} seed ${String(season.seed)} ${season.variant}: ${f.rule} ${f.at}: ${f.detail}`;

export const DEFAULT_ANSWERS: OnboardingDraft = {
  step: 7,
  primaryGoal: "general",
  daysPerWeek: 3,
  equipment: "full_gym",
  runFrequency: "none",
  runMode: "freeform",
  weeklyRunDays: 0,
  raceDistance: "10k",
  raceTargetDate: "",
  injuries: ["none"],
  gender: "male",
  heightCm: 178,
  weightKg: 80,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "beginner",
};

/** A Monday. A 26-week season from it crosses Auckland's change of clocks
 *  on 5 April 2026. */
export const DEFAULT_START = "2026-03-09";

/** A lift's place in the plan: the same exercise can fill two slots, heavy
 *  on one day and for reps on another. */
const slotOf = (ex: ProgramExercise) => ex.instanceId ?? ex.exerciseId;

const day = (date: string, n: number) =>
  localDateString(addLocalDays(parseLocalDate(date), n));
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekOf = (date: string) => localWeekKey(parseLocalDate(date));

/** The clock at local noon on `date`. */
function atNoon(date: string): void {
  vi.setSystemTime(parseLocalDate(date).getTime() + 12 * 3600 * 1000);
}

const isLoaded = (ex: ProgramExercise) =>
  !isBodyweightExerciseId(ex.exerciseId) && ex.repUnit !== "seconds";
const isBarbell = (exerciseId: string) =>
  getExerciseById(exerciseId)?.equipment === "Barbell";

/** The week number after `weeks` rolled weeks, the first of them trained
 *  or not: an untrained week holds it, and it goes round after 52. A
 *  lighter week the person took, trained, ends its four-week cycle (Lift4
 *  (9), Pgm7 A4): the next week starts the next cycle, so the calendar's
 *  next lighter week comes four trained weeks later. */
function expectedWeekNumber(
  from: number,
  trained: boolean,
  weeks: number,
  tookLighterWeek = false
): number {
  if (weeks === 0 || !trained) return from;
  const next = tookLighterWeek ? Math.ceil(from / 4) * 4 + 1 : from + 1;
  return next > 52 ? 1 : next;
}

/** The rollover as the app runs it each time it opens: the run-side effect,
 *  then the lift-side one, each again on what was saved, until neither
 *  moves. Each save stamps `updatedAt` (`commitProgramTransition`), and one
 *  that let a race go takes it off the profile with it (`RACE_LET_GO`). */
function rollOver(
  state: ProgramState,
  profile: UserProfile,
  today: string,
  failures: RuleFailure[],
  layoff: LayoffClass,
  recentRuns: readonly DatedRun[] | null
): { state: ProgramState; profile: UserProfile } {
  const todayKey = weekOf(today);
  for (let pass = 0; pass < 20; pass++) {
    // The day: the week reached plans no run before it.
    const run = rollRunWeeks(state, profile, today, layoff, recentRuns);
    if (run.weeks > 0) {
      state = { ...run.state, updatedAt: Date.now() };
      if (run.isRaceLetGo) profile = { ...profile, ...RACE_LET_GO };
      continue;
    }
    const returned = rebuiltOnReturn(state, profile, today, layoff, recentRuns);
    if (returned) {
      state = { ...returned, updatedAt: Date.now() };
      continue;
    }
    const lift = rollLiftWeeks(state, profile, todayKey, recentRuns);
    if (lift.weeks > 0) {
      const trained = state.workouts.some((d) => d.completed);
      // A lighter week taken from Train: the command's snapshot of this
      // week, where the calendar brings lighter weeks.
      const tookLighterWeek =
        state.currentPhase === "deload" &&
        deloadIsThisWeeks(state) &&
        lighterWeeksScheduled(profile.experience, state.workouts.length);
      const expected = expectedWeekNumber(
        state.weekNumber,
        trained,
        lift.weeks,
        tookLighterWeek
      );
      if (!state.runPlan && lift.state.weekNumber !== expected)
        failures.push({
          rule: "week-number",
          at: todayKey,
          detail: `week ${String(state.weekNumber)}, ${trained ? "trained" : "untrained"}, rolled ${String(lift.weeks)} to ${String(lift.state.weekNumber)}, not ${String(expected)}`,
        });
      state = { ...lift.state, updatedAt: Date.now() };
      continue;
    }
    return { state, profile };
  }
  throw new Error("the rollover kept moving after 20 passes");
}

/** The plan's heaviest prescription for an exercise id: a lift can appear
 *  on two days, heavy on one and for reps on the other. */
function prescriptionOf(
  state: ProgramState,
  exerciseId: string
): Prescription | null {
  let top: Prescription | null = null;
  for (const d of state.workouts)
    for (const ex of d.exercises)
      if (ex.exerciseId === exerciseId && (!top || ex.weight > top.weight))
        top = { weight: ex.weight, reps: ex.reps, sets: ex.sets };
  return top;
}

/** Plan invariants, checked at the end of every week. */
function planFailures(state: ProgramState, at: string): RuleFailure[] {
  const out: RuleFailure[] = [];
  const add = (rule: Rule, detail: string) => out.push({ rule, at, detail });
  const smallPlates = state.settings?.smallPlates ?? false;
  for (const d of state.workouts) {
    for (const ex of d.exercises) {
      const where = `${d.dayName} ${ex.exerciseId}`;
      if (!Number.isFinite(ex.weight) || ex.weight < 0)
        add("bad-number", `${where}: weight ${String(ex.weight)}`);
      if (!Number.isInteger(ex.sets) || ex.sets < 1)
        add("bad-number", `${where}: sets ${String(ex.sets)}`);
      if (!Number.isInteger(ex.reps) || ex.reps < 1)
        add("bad-number", `${where}: reps ${String(ex.reps)}`);
      if (isLoaded(ex) && ex.weight === 0) add("no-load", `${where}: 0 kg`);
      if (ex.weight > 0 && !isBodyweightExerciseId(ex.exerciseId)) {
        const grid = loadGridFor(ex.exerciseId, smallPlates);
        if (Math.abs(grid.nearest(ex.weight) - ex.weight) > 1e-6)
          add("off-grid", `${where}: ${String(ex.weight)} kg`);
        if (isBarbell(ex.exerciseId) && ex.weight < BAR_KG)
          add("below-bar", `${where}: ${String(ex.weight)} kg`);
      }
    }
  }
  if (
    JSON.stringify(normalizeProgramState(state)) !==
    JSON.stringify(normalizeProgramState(normalizeProgramState(state)))
  )
    add("normalise", "normalising the plan twice changes it");
  return out;
}

/** A week starts from the plan's own sets (`advanceWeek`): half of them in
 *  a lighter week, one fewer in the first week back, otherwise all. */
function weekStartFailures(state: ProgramState, date: string): RuleFailure[] {
  const out: RuleFailure[] = [];
  if (state.raceWeek) return out;
  const firstWeekBack = (state.easingBack?.weeksLeft ?? 0) >= EASING_BACK_WEEKS;
  for (const d of state.workouts) {
    for (const ex of d.exercises) {
      const base = ex.baseSets ?? ex.sets;
      const expected =
        state.currentPhase === "deload"
          ? Math.max(1, Math.ceil(base / 2))
          : firstWeekBack
            ? Math.max(1, base - 1)
            : base;
      if (ex.sets !== expected)
        out.push({
          rule: "week-sets",
          at: date,
          detail: `${d.dayName} ${ex.exerciseId}: ${String(ex.sets)} sets, not ${String(expected)} (${state.currentPhase}, the plan's ${String(base)})`,
        });
      if (
        state.currentPhase !== "deload" &&
        (ex.preDeloadWeight !== undefined || ex.preDeloadReps !== undefined)
      )
        out.push({
          rule: "stash",
          at: date,
          detail: `${d.dayName} ${ex.exerciseId} keeps a lighter week's stash`,
        });
    }
  }
  return out;
}

/** Whether the persona sat their race out with the runs off, or on the run
 *  and walk, and said so before it. */
function isRaceSatOut(
  persona: LiftPersona,
  season: Season,
  raceDate: string
): boolean {
  const pauses = persona.actions?.pauses;
  if (!pauses || pauses.kind === "sore" || pauses.kind === "cold") return false;
  const raceWeek =
    season.runWeeks.findIndex((w) => weekOf(w.weekStart) === weekOf(raceDate)) +
    1;
  return (
    raceWeek >= pauses.week &&
    raceWeek < pauses.week + pauses.weeks &&
    !season.runs.some((run) => run.date === raceDate)
  );
}

/**
 * Lift4 (10)'s race weeks, read off the calendar rather than the run plan's
 * own count: the two weeks before race week are lighter (`taper`), race
 * week is one short session (`race`), at least three days before the race,
 * and the week after is light (`after`). After a marathon or longer the week
 * after that starts its legs a step back (`back`), at full length. On a yes at race setup the leg
 * lifts are trimmed (`build`) in the run plan's build weeks before those,
 * and never on a no. A race not run (`isRaceUnrun`) has no weeks after it:
 * the lifts go on.
 */
function raceWeekFailures(
  season: Season,
  raceDate: string,
  distance: string | undefined,
  legTrim: boolean,
  isRaceUnrun: boolean,
  /** The first day of the weeks that are another race's (C2), theirs to
   *  check; the season's end without one. */
  until = "9999-12-31"
): RuleFailure[] {
  const out: RuleFailure[] = [];
  const add = (at: string, detail: string) =>
    out.push({ rule: "race-weeks", at, detail });
  const raceWeek = parseLocalDate(weekOf(raceDate)).getTime();
  season.weeks.forEach((w, i) => {
    if (w.weekStart >= until) return;
    const toRace = Math.round(
      (raceWeek - parseLocalDate(weekOf(w.weekStart)).getTime()) / (7 * DAY_MS)
    );
    const expected =
      toRace === 1 || toRace === 2
        ? "taper"
        : toRace === 0
          ? "race"
          : toRace === -1 && !isRaceUnrun
            ? "after"
            : toRace === -2 && !isRaceUnrun && legFreeDays(distance) >= 5
              ? "back"
              : null;
    const phase = expected === "back" ? "progression" : "deload";
    const marked = w.raceWeek ? ` (${w.raceWeek})` : "";
    if (expected && (w.raceWeek !== expected || w.phase !== phase))
      add(
        w.weekStart,
        `${String(toRace)} weeks to race week: ${w.phase}${marked}, not a ${phase} ${expected} week`
      );
    if (!expected && w.raceWeek && w.raceWeek !== "build")
      add(w.weekStart, `${String(toRace)} weeks to race week, marked${marked}`);
    // The trim runs through the run plan's build (`isRaceBuildWeek`: a
    // marathon's first taper week too), outside a lighter week.
    const runPhase = season.runWeeks[i]?.phase;
    if (
      toRace > 2 &&
      w.phase !== "deload" &&
      (runPhase === "build" || runPhase === "taper") &&
      (w.raceWeek === "build") !== legTrim
    )
      add(
        w.weekStart,
        `a ${runPhase} week ${legTrim ? "without" : "with"} the leg trim, on a ${legTrim ? "yes" : "no"} at setup`
      );
  });
  const restFrom = day(raceDate, -2);
  const inRaceWeek = season.sessions.filter(
    (s) => weekOf(s.date) === weekOf(raceDate)
  );
  if (inRaceWeek.length > 1)
    add(
      raceDate,
      `${String(inRaceWeek.length)} sessions in race week: ${inRaceWeek.map((s) => `${s.date} ${s.dayName}`).join(", ")}`
    );
  for (const s of season.sessions)
    if (s.date >= restFrom && s.date <= raceDate)
      add(s.date, `${s.dayName}, within two days of the race on ${raceDate}`);
  return out;
}

const DAY_MS = 86_400_000;

/** What the session did to a slot, from the plan before and after it. */
function outcomeOf(
  before: ProgramExercise,
  after: ProgramExercise | undefined,
  lifted: number
): LiftOutcome {
  if (!after) return "hold";
  if (isLoaded(before) && lifted !== before.weight) return "own weight";
  if (after.weight > before.weight) return "step";
  if (after.weight < before.weight) return "lowered";
  if (!isLoaded(before) && after.reps < before.reps) return "lowered";
  if (after.reps > before.reps) return "reps";
  if ((after.consecutiveFailures ?? 0) > (before.consecutiveFailures ?? 0))
    return "miss";
  return "hold";
}

/** Why a session, or a lift in it, is light on purpose. */
export type LightByDesign =
  | false
  | "a lighter week"
  | "an easier session"
  | "a session beside the long run";

/**
 * Why a change to a loaded lift's numbers after a session is not one the
 * rules sheet allows (`liftRules.ts`, Lift4 (6)-(8)), or null when it is.
 * Written from the sheet, not from the engine, so the two can disagree:
 *
 * - the weight goes up only when every set hit its target (a step: the next
 *   weight, or the reps stretched when the step is too big), when the
 *   person lifted more (the plan follows, and can step from there), or on
 *   a lowered lift's way back after a session that is not a miss: a step, or
 *   where a race brought it down no more than half of what is left to the
 *   weight the race found it at, to the nearest weight;
 * - it comes down only when the person lifted less, or on the second miss
 *   in a row at the plan's weight, to 10% lighter by at least one step,
 *   and never under the empty bar or to nothing (`lowerWithinKit`);
 * - in a lighter week, or a session taken easier today, it never comes
 *   down;
 * - a leg lift at half weight beside Sunday's long run leaves the plan as it
 *   was, whatever was done with it, unless the person lifted more than the
 *   plan (H3's STATUS of 1 January 2027);
 * - the reps climb only when every set hit its target.
 */
export function unexplainedChange(
  before: ProgramExercise,
  after: ProgramExercise,
  lifted: number,
  reps: readonly number[],
  /** The session, or this lift in it, is light by design: which kind, or
   *  false. */
  lighter: LightByDesign,
  grid: LoadGrid
): string | null {
  const e = 1e-6;
  const w0 = before.weight;
  const w1 = after.weight;
  const done = reps.filter((r) => r > 0);
  const target = before.reps;
  const bottom = Math.min(target, before.baseReps ?? target);
  const everySet =
    done.length >= Math.min(2, Math.max(1, before.sets)) &&
    done.every((r) => r >= target);
  const atPlan = Math.abs(lifted - w0) < 0.01;
  const missed =
    atPlan && done.reduce((n, r) => n + r, 0) < bottom * done.length;
  const from = before.lowered?.unit === "kg" ? before.lowered.from : null;
  const what = `${String(w0)} kg × ${String(target)} → ${String(w1)} kg × ${String(after.reps)}, lifted ${String(lifted)} kg × [${done.join(",")}]`;

  if (lighter === "a session beside the long run" && lifted <= w0 + e) {
    const isSame =
      Math.abs(w1 - w0) < e &&
      after.reps === before.reps &&
      (after.consecutiveFailures ?? 0) === (before.consecutiveFailures ?? 0);
    return isSame ? null : `moved in ${lighter}: ${what}`;
  }
  if (lighter) {
    if (w1 < w0 - e) return `came down in ${lighter}: ${what}`;
    if (w1 > w0 + e && Math.abs(w1 - lifted) > e)
      return `rose in ${lighter} past the weight lifted: ${what}`;
    return null;
  }
  /** The most a lowered lift takes on its way back from this weight. */
  const raced =
    before.lowered?.rested === "race" ? (before.lowered.atRace ?? from) : null;
  const wayBack = (at: number) =>
    from === null || at >= from
      ? null
      : raced !== null && at < raced
        ? Math.max(
            Math.min(from, grid.above(at)),
            Math.min(raced, grid.above(grid.nearest((at + raced) / 2)))
          )
        : Math.min(from, grid.above(at));
  if (!atPlan) {
    const up =
      lifted > w0
        ? Math.max(grid.above(lifted), wayBack(lifted) ?? 0)
        : grid.above(lifted);
    if (w1 < lifted - e || w1 > up + e)
      return `didn't follow the weight lifted: ${what}`;
    return null;
  }
  if (w1 > w0 + e) {
    const step = everySet && w1 <= grid.above(w0) + e;
    const back = !missed && w1 <= (wayBack(w0) ?? -Infinity) + e;
    if (!step && !back) return `rose without every set at its target: ${what}`;
    return null;
  }
  if (w1 < w0 - e) {
    const second =
      missed &&
      (before.consecutiveFailures ?? 0) + 1 >= MISSES_BEFORE_LOWERING &&
      Math.abs(
        w1 -
          (lowerWithinKit(before.exerciseId, w0, loweredLoad(grid, w0)) ?? w0)
      ) < e;
    if (!second) return `came down without a second miss in a row: ${what}`;
    return null;
  }
  if (after.reps > target && !everySet)
    return `reps climbed without every set at its target: ${what}`;
  return null;
}

export function simulateLiftSeason(
  persona: LiftPersona,
  options: SeasonOptions
): Season {
  const variant = options.variant ?? BASE_VARIANT;
  const start = options.start ?? persona.start ?? DEFAULT_START;
  const restoreIds = setInstanceIdSource(
    sequentialInstanceIds(`${persona.name}-${String(options.seed)}`)
  );
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    atNoon(start);
    const answers = { ...DEFAULT_ANSWERS, ...persona.answers };
    // R5: setup asks someone who runs already, setting up a race, how much
    // they run, and the plan starts there.
    const runningStart =
      options.runningStart !== undefined
        ? options.runningStart
        : runnerStartingPoint(persona, start);
    const plan = buildOnboardingPlan(answers, persona.nutrition, start, {
      ...(runningStart ? { runningBaseline: runningStart } : {}),
      runFitness: setupRecentRace(persona.running),
    });
    let state = migrateProgramState(
      normalizeProgramState(plan.programState),
      weekOf(start)
    );
    const varyPlan = options.planVariant?.start();
    if (varyPlan) state = varyPlan(state, start);
    const varyProgression = options.progressionVariant?.start();
    // The day the account began and setup finished, as the server stamps
    // them (`createdAt`, and `completeOnboarding`'s `onboardingCompletedAt`):
    // a new runner's first weeks count from it (`profileNewRunnerUntil`).
    const createdAtMs = Date.now();
    const stamp = { toMillis: () => createdAtMs };
    let profile = {
      uid: `sim-${persona.name}`,
      onboardingComplete: true,
      createdAt: stamp,
      onboardingCompletedAt: stamp,
      ...plan.profileUpdates,
      experience: answers.experience,
      weightKg: answers.weightKg,
      gender: answers.gender,
      // Setup's own save: the year of birth, once typed (Onboarding.tsx).
      ...(answers.birthYearText
        ? { birthYear: Number(answers.birthYearText) }
        : {}),
      // Setup saves it with the plan (Onboarding.tsx): a new runner's first
      // weeks read it when a plan is rebuilt (`profileNewRunnerUntil`).
      runFrequency: answers.runFrequency,
      // Setup's own answer (Onboarding.tsx): what they train.
      athleteType:
        answers.trainingActivity === "running"
          ? "Runner"
          : answers.trainingActivity === "both"
            ? "Hybrid"
            : "Lifter",
    } as unknown as UserProfile;

    const lifter = new VirtualLifter(persona.lifter, options.seed, variant);
    const saved: {
      id: string;
      date: string;
      exercises: WorkoutExercise[];
      programmeCompletion?: SavedProgrammeCompletion;
    }[] = [];
    const met = new Set<string>();
    const handledReturns = new Set<string>();
    const season: Season = {
      persona: persona.name,
      seed: options.seed,
      variant: variant.name,
      sessionMinutes: sessionMinutesFor(state.sessionMinutes),
      sessions: [],
      weeks: [],
      events: [],
      failures: [],
      runs: [],
      runWeeks: [],
    };
    const fail = (rule: Rule, at: string, detail: string) =>
      season.failures.push({ rule, at, detail });
    const sender = new CommandSender(`${persona.name}-${String(options.seed)}`);
    /** A command the app sends, for the person or on its own, and the plan
     *  as the app holds it after: the stored document as read back, or for
     *  a lighter week, loaded again (`sendDeloadCommand` normalises and
     *  migrates what it reads). A refusal leaves the plan as it was. */
    const send = (
      at: string,
      command: { kind: string } & Record<string, unknown>,
      what: string,
      reread: "raw" | "loaded" = "raw"
    ): boolean => {
      const out = sender.send(state, profile, command);
      if (!out.applied) {
        if ("refused" in out)
          fail("refused", at, `${what} (${command.kind}): ${out.refused}`);
        else
          fail(
            "unstorable",
            at,
            `${what} (${command.kind}): ${out.unstorable}`
          );
        return false;
      }
      state =
        reread === "loaded"
          ? migrateProgramState(
              normalizeProgramState(out.state, {
                primaryGoal: profile.primaryGoal,
              }),
              weekOf(at)
            )
          : out.state;
      if (out.profile) profile = { ...profile, ...out.profile };
      season.events.push(`${at}: ${what}`);
      return true;
    };
    /** The day as `observeDay` sees it. */
    const observe = (
      moment: ObservedDay["moment"],
      date: string,
      card: TodaySession | null
    ) =>
      options.observeDay?.({
        moment,
        date,
        state,
        profile,
        workouts: saved,
        runs: runSide?.saved ?? [],
        claimMap: runSide?.claims(state, date) ?? new Map(),
        card,
      });
    const running = persona.running;
    const runSide = running
      ? new RunSide(persona.name, running, options.seed, options.runnerVariant)
      : null;
    if (runSide) profile = runSide.settings(profile, start);
    for (const rd of state.runDays ?? [])
      if (rd.date && rd.date < start)
        fail(
          "before-plan",
          start,
          `${rd.date} ${rd.templateId}, in a plan made ${start}`
        );
    /** Days a lift session loaded the legs (`isLowerBodyDay`). */
    const legDays: string[] = [];
    let runsOffered = 0;
    let offered = 0;
    let done = 0;
    let opened: string | null = null;

    // Weeks are the app's, Monday to Sunday: a season that starts mid-week
    // has a short first week.
    let week = 1;
    let weekFrom = start;
    for (let d = 0; d < options.weeks * 7; d++) {
      const date = day(start, d);
      const resting = persona.breaks?.includes(week) ?? false;
      atNoon(date);

      // The server's morning comes whether or not the app is opened; on
      // the first day the account is made at noon, after it.
      if (runSide && d > 0)
        ({ state, profile } = runSide.serverMorning(state, profile, date));

      if (!(resting && persona.awayFromApp)) {
        // Opening the app: the rollover, and a new week's first look.
        const hadRace = profile.raceGoal;
        ({ state, profile } = rollOver(
          state,
          profile,
          date,
          season.failures,
          runSide?.layoff(date) ?? "none",
          runSide?.recentRuns() ?? null
        ));
        if (hadRace && !profile.raceGoal)
          season.events.push(
            `${date}: the ${hadRace.distance} of ${hadRace.targetDate} went by on the run and walk, and was let go`
          );
        if (varyPlan) state = varyPlan(state, date, profile);
        if (runSide && raceWeekNeedsBuilding(state, profile, date))
          fail(
            "race-week-stale",
            date,
            "this week's race runs no longer match the race"
          );
        if (runSide) profile = runSide.deriveBenchmark(profile, date);
        options.observeHome?.({
          date,
          state,
          profile,
          recentRuns: runSide?.recentRuns() ?? null,
          recentLayoff: runSide?.layoff(date) ?? "none",
        });
        const weekOpened = opened === null || weekOf(opened) !== weekOf(date);
        if (weekOpened) season.failures.push(...weekStartFailures(state, date));
        opened = date;
        const newRace = persona.running?.newRace;
        if (runSide && newRace && weekOpened && week === newRace.week)
          ({ state, profile } = runSide.saveNewRace(
            state,
            profile,
            date,
            newRace
          ));

        // Home's welcome back after a break: answered the day the person
        // comes back to train, once per break.
        const back = assessTrainingReturn({
          workouts: saved,
          runs: null,
          todayKey: date,
          lifting: true,
          running: "none",
        }).lift;
        if (
          !resting &&
          back.welcomeBack &&
          back.dismissKey &&
          !handledReturns.has(back.dismissKey)
        ) {
          handledReturns.add(back.dismissKey);
          if (persona.easesBackIn && state.workouts.length > 0) {
            state = {
              ...easeBackIn(state, back.easeBackShare),
              updatedAt: Date.now(),
            };
            season.events.push(
              `${date}: eased back in at ${String(back.easeBackShare)} after ${String(back.daysAway)} days`
            );
          } else {
            season.events.push(
              `${date}: kept the old weights after ${String(back.daysAway)} days`
            );
          }
        }

        // The light legs before a race early in the week, laid again each day
        // the app is opened (`relaidBeforeRace`, in useProgram).
        const relaid = relaidBeforeRace(state, profile.weekSchedule, date);
        if (relaid) state = { ...state, workouts: relaid };

        // The race's rest days (Lift4 (10)): from two days out the app skips
        // each session not done, through the Skip command, after the
        // rollovers (`raceRestSkips`, in useProgram).
        for (let guard = 0; guard < 7; guard++) {
          const index = raceRestSkips(state, date)[0];
          const pre =
            index === undefined ? null : workoutDayPrecondition(state, index);
          if (
            !pre ||
            !send(
              date,
              { kind: "skipWorkoutDay", ...pre },
              `the app skipped ${state.workouts[pre.dayIndex].dayName} for the race`
            )
          )
            break;
        }
        const actions = persona.actions;
        if (actions && weekOpened) planTheWeek(actions, date);
        if (actions?.dismissesFellBehind && state.pendingFellBehindPrompt)
          send(
            date,
            { kind: "dismissFellBehindPrompt" },
            "said not now to falling behind"
          );

        if (actions?.sundaysOut?.onMonday) longRunOnMonday(actions, date);

        // Home's card, and the session it starts, from the week laid out
        // as Home lays it out (TrainWk1).
        const claimMap = runSide?.claims(state, date) ?? new Map();
        const card = todaySession({
          today: date,
          profile,
          programState: state,
          claimMap,
          workouts: saved,
          week: layOutWeek({
            weekKey: weekOf(date),
            today: date,
            profile,
            programState: state,
            workouts: saved,
            runs: runSide?.saved ?? [],
            claimMap,
          }),
          createdAtMs,
          nowMs: Date.now(),
          lifetimeRuns: runSide?.saved.length ?? 0,
          lifetimeMeals: 0,
        });
        observe("morning", date, card);
        const raceDate = state.runPlan?.raceGoal?.targetDate;
        if (
          runSide &&
          profile.runMode === "race_prep" &&
          raceDate === date &&
          state.runPlan?.phase !== "recovery" &&
          !card.run?.runDay
        )
          fail(
            "race-day-card",
            date,
            `Home's card is a ${card.type} day's, with no run on race day`
          );

        // The run Home's card starts, or a free run on their own days. On
        // race day they race, from Train when Home's card has no run.
        const runToday = () => {
          if (!runSide || !running) return;
          const able = !resting && runSide.runner.today().kind !== "stopped";
          const afterHeavyLegs = legDays.some(
            (d) => d >= day(date, -2) && d <= date
          );
          const race = (state.runDays ?? []).find(
            (rd) =>
              rd.date === date &&
              rd.type === "race" &&
              getScheduledRunStatus(rd) === "planned"
          );
          const offeredRun =
            card.run?.runDay &&
            !card.run.completed &&
            getScheduledRunStatus(card.run.runDay) === "planned"
              ? card.run.runDay
              : null;
          if (offeredRun) runsOffered++;
          // A run dated today that Home doesn't show. Someone who moved it
          // there knows it is today's, and starts it from Train.
          const hidden = (state.runDays ?? []).find(
            (rd) =>
              rd.date === date &&
              rd.type !== "race" &&
              getScheduledRunStatus(rd) === "planned" &&
              rd.id !== offeredRun?.id
          );
          if (hidden && !offeredRun)
            fail(
              "run-day-card",
              date,
              `${hidden.userOverride || hidden.templateId} is planned today, and Home's card is a ${card.type} day’s`
            );
          const fromTrain =
            hidden && !offeredRun && persona.actions?.longRunOn !== undefined
              ? hidden
              : null;
          const planned = race ?? offeredRun ?? fromTrain;
          if (planned) {
            // D4: a Sunday that went, and the long run they mean to do on
            // the Monday after it.
            const busy =
              parseLocalDate(date).getDay() === 0 &&
              !!persona.actions?.sundaysOut?.weeks.includes(week);
            const goes =
              able &&
              !busy &&
              (planned === race ||
                runSide.runner.chance(running.runShare) ||
                !!planned.carried);
            if (planned === fromTrain && goes)
              season.events.push(
                `${date}: started the ${planned.userOverride || planned.templateId} from Train`
              );
            if (!goes) {
              const skips = persona.actions?.skipsRuns;
              if (
                !busy &&
                planned === offeredRun &&
                planned.id &&
                skips !== undefined &&
                runSide.runner.chance(skips)
              )
                send(
                  date,
                  {
                    kind: "transitionRunDay",
                    runDayId: planned.id,
                    to: "skipped",
                  },
                  `skipped the ${planned.userOverride || planned.templateId}`
                );
              return;
            }
            const result = runSide.run(state, profile, date, planned, {
              afterHeavyLegs,
            });
            state = result.state;
            season.runs.push(result.record);
            // A tempo is judged on its whole run, warm-up and cool-down
            // included (running-engine-audit §2.3): one run at its pace
            // reads slow.
            const { done: ran, verdict, type } = result.record;
            if (type === "tempo" && verdict === "slow" && !ran.tooFast)
              fail(
                "verdict-slow",
                date,
                `${result.record.templateId}: its tempo held, ${String(Math.round(ran.pace))} s/km over the whole run`
              );
            if (planned.date === date && !result.record.counted)
              fail(
                "not-counted",
                date,
                `${result.record.templateId}: ${result.record.done.km.toFixed(1)} km at ${String(Math.round(result.record.done.pace))} s/km`
              );
            return;
          }
          const free = running.freeRuns?.find(
            (f) => f.day === parseLocalDate(date).getDay()
          );
          if (free && able) {
            const result = runSide.run(state, profile, date, null, {
              afterHeavyLegs,
              freeMinutes: free.minutes,
            });
            state = result.state;
            season.runs.push(result.record);
          }
        };
        if (persona.runsFirst) runToday();

        const lift = card.lift;
        if (lift && lift.status === "planned" && lift.index !== null) {
          offered++;
          // Train's today, by the week's own rule (Eng1 call 3).
          const train = nextPlanLiftIndex(
            state,
            profile,
            date,
            saved,
            runSide?.saved
          );
          if (lift.index !== train)
            fail(
              "home-train",
              date,
              `Home offers workout ${String(lift.index)}, Train's next is ${String(train)}`
            );
          if (!resting && lifter.chance(persona.sessionShare)) {
            const result = runSession(
              state,
              lift.index,
              date,
              card.restContext
            );
            state = result.state;
            if (result.session) {
              season.sessions.push(result.session);
              done++;
              if (
                isLowerBodyDay(state.workouts[lift.index] ?? { exercises: [] })
              )
                legDays.push(date);
            }
          } else if (
            !resting &&
            persona.actions?.skipsLifts !== undefined &&
            lifter.chance(persona.actions.skipsLifts)
          ) {
            const pre = workoutDayPrecondition(state, lift.index);
            if (pre)
              send(
                date,
                { kind: "skipWorkoutDay", ...pre },
                `skipped ${state.workouts[lift.index].dayName}`
              );
          }
        }
        // Start on Train on a day Home's card offers no lift to start: the
        // cursor's next, done where the plan did not put it.
        const elsewhere = persona.actions?.liftsOnOtherDays;
        if (
          !resting &&
          elsewhere !== undefined &&
          !(lift && lift.status === "planned") &&
          lifter.chance(elsewhere)
        ) {
          const index = nextPlanLiftIndex(
            state,
            profile,
            date,
            saved,
            runSide?.saved
          );
          if (index >= 0) {
            const result = runSession(state, index, date, card.restContext);
            state = result.state;
            if (result.session) {
              season.sessions.push(result.session);
              done++;
              season.events.push(
                `${date}: started ${state.workouts[index].dayName} from Train`
              );
              if (isLowerBodyDay(state.workouts[index] ?? { exercises: [] }))
                legDays.push(date);
            }
          }
        }
        const outside = persona.actions?.outsidePlan;
        if (!resting && outside !== undefined && lifter.chance(outside)) {
          saved.unshift({ id: `outside-${date}`, date, exercises: [] });
          season.events.push(`${date}: a session outside the plan`);
        }
        if (!persona.runsFirst) runToday();
        observe("evening", date, null);
      }

      runSide?.runner.endDay();
      lifter.endDay();
      const lastDay = d === options.weeks * 7 - 1;
      if (parseLocalDate(date).getDay() === 0 || lastDay) {
        lifter.endWeek();
        season.failures.push(...planFailures(state, `week ${String(week)}`));
        season.weeks.push({
          week,
          weekStart: weekFrom,
          weekNumber: state.weekNumber,
          phase: state.currentPhase,
          offered,
          done,
          trueMax: Object.fromEntries(
            persona.tracked.map((id) => [id, lifter.trueMax(id)])
          ),
          plan: Object.fromEntries(
            persona.tracked.map((id) => [id, prescriptionOf(state, id)])
          ),
          ...(state.raceWeek ? { raceWeek: state.raceWeek } : {}),
        });
        offered = 0;
        done = 0;
        if (runSide) season.runWeeks.push(runWeek(week, weekFrom, date));
        runsOffered = 0;
        week++;
        weekFrom = day(date, 1);
      }
    }
    if (runSide) {
      // A race two weeks gone that the plan still prepares for.
      const goal = profile.raceGoal;
      const last = day(start, options.weeks * 7 - 1);
      if (
        profile.runMode === "race_prep" &&
        goal?.targetDate &&
        goal.targetDate < day(last, -14) &&
        state.runPlan?.phase !== "recovery"
      )
        fail(
          "race-unresolved",
          last,
          `still preparing for the ${goal.distance} on ${goal.targetDate}`
        );
      const raceDate = persona.answers.raceTargetDate;
      if (
        persona.tracked.length > 0 &&
        persona.answers.runMode === "race_prep" &&
        raceDate
      )
        season.failures.push(
          ...raceWeekFailures(
            season,
            raceDate,
            persona.answers.raceDistance,
            // Setup's switch is on unless turned off (Eng1 call 4).
            persona.answers.raceLegTrim !== false,
            isRaceSatOut(persona, season, raceDate),
            running?.newRace && day(start, 7 * (running.newRace.week - 1))
          )
        );
      season.events.push(...runSide.events);
      season.events.sort();
    }
    return season;

    /** The person's first look at a new week, on Train: a lift replaced in
     *  the plan, a lighter week after a bad one, the long run moved to
     *  their day. */
    function planTheWeek(actions: PersonActions, date: string): void {
      const replace = actions.replace;
      if (replace && week === replace.week) {
        const dayIndex = state.workouts.findIndex((d) =>
          d.exercises.some((ex) => ex.exerciseId === replace.exerciseId)
        );
        const pre =
          dayIndex >= 0 ? workoutDayPrecondition(state, dayIndex) : null;
        const old = pre
          ? state.workouts[dayIndex].exercises.find(
              (ex) => ex.exerciseId === replace.exerciseId
            )
          : undefined;
        if (pre && old?.instanceId) {
          // Train's "Replace exercise" (`replaceExerciseInDay`).
          const calibrated = weightAfterExerciseSwap(
            { ...old, weight: planWeightOf(old) },
            replace.replacementId,
            loadContextFrom(profile)
          );
          const loads = standInLoads(
            old,
            {
              exerciseId: replace.replacementId,
              reps: old.reps,
              movementCategory: calibrated.movementCategory,
            },
            calibrated.weight,
            state.settings?.smallPlates === true,
            state.settings?.loadUnit ?? "kg"
          );
          send(
            date,
            {
              kind: "replaceExercise",
              ...pre,
              oldInstanceId: old.instanceId,
              replacementExerciseId: replace.replacementId,
              ...replacementLoads(loads),
            },
            `replaced ${replace.exerciseId} with ${replace.replacementId} at ${String(loads.weight)} kg`
          );
        }
      }
      const after = actions.lighterWeekAfterMisses;
      if (
        after !== undefined &&
        state.workouts.length > 0 &&
        lighterWeekAllowed(state)
      ) {
        const lastWeek = weekOf(day(date, -7));
        const misses = season.sessions
          .filter((s) => weekOf(s.date) === lastWeek)
          .flatMap((s) => s.lifts)
          .filter(
            (l) => l.outcome === "miss" || l.outcome === "lowered"
          ).length;
        if (misses >= after) {
          // Train's menu (`applyDeloadWeek` in useProgram): the week's runs
          // a rung easier with it.
          const runSwaps = planDeloadWeek(state.runDays ?? [], date).map(
            (swap) => ({
              runDayId: String(swap.key),
              templateId: swap.toTemplateId,
            })
          );
          send(
            date,
            {
              kind: "applyDeloadWeek",
              expectedWeekNumber: state.weekNumber,
              // As the app sends it (useProgram's sendDeloadCommand).
              expectedWeekKey:
                deloadWeekKey(state) ?? localWeekKey(parseLocalDate(date)),
              ...(runSwaps.length > 0 ? { runSwaps } : {}),
            },
            `took a lighter week after ${String(misses)} misses`,
            "loaded"
          );
        }
      }
      const pauses = actions.pauses;
      if (pauses && runSide && week >= pauses.week) {
        const reading = {
          today: date,
          recentLayoff: runSide.layoff(date),
          recentRuns: runSide.recentRuns(),
        };
        const at = week - pauses.week;
        const said =
          at === 0
            ? pausedPlan(state, profile, pauses.kind, reading)
            : at === pauses.weeks
              ? betterPlan(state, profile, reading)
              : at < pauses.weeks
                ? stillPaused(state, date)
                : null;
        if (said) {
          state = { ...said, updatedAt: Date.now() };
          season.events.push(
            `${date}: ${at === 0 ? `said it: ${pauses.kind}` : at === pauses.weeks ? "said it is better" : "said it is the same"}`
          );
        }
      }
      const crowded = actions.crowdedWeeks;
      if (crowded?.weeks.includes(week)) cutTheWeek(crowded, date);
      const target = actions.longRunOn;
      if (target !== undefined) {
        const long = (state.runDays ?? []).find(
          (rd) =>
            rd.weekKey === weekOf(date) &&
            runTypeOf(rd.userOverride || rd.templateId) === "long" &&
            rd.dayIndex !== target &&
            canRescheduleRun(rd)
        );
        const option = long
          ? resolveRunMoveOptions({
              source: long,
              runDays: state.runDays ?? [],
              weekSchedule: profile.weekSchedule ?? [],
              todayKey: date,
            }).find((o) => o.dayIndex === target)
          : undefined;
        if (long?.id && option?.available)
          send(
            date,
            { kind: "moveRunDay", runDayId: long.id, targetDayIndex: target },
            `moved the long run from ${DAY_NAMES[long.dayIndex]} to ${DAY_NAMES[target]}`
          );
      }
    }

    /** D4: Sunday's long run, put on tomorrow or done today, where the app
     *  offers it. */
    function longRunOnMonday(actions: PersonActions, date: string): void {
      const { weeks } = actions.sundaysOut!;
      const today = parseLocalDate(date).getDay();
      const at = weeks.indexOf(today === 0 ? week : week - 1);
      if (!runSide || at < 0 || today !== at % 2) return;
      const offer = longRunOffer(state, date, runSide.saved);
      if (offer?.run.id)
        send(
          date,
          {
            kind: "carryRunToMonday",
            runDayId: offer.run.id,
            // As the app sends it. Without one the server judges the move
            // by the earliest date anywhere, still Saturday for somebody on
            // a Sunday in Kiritimati, and refuses it.
            timeZone: getDeviceTimezone(),
            ...(today === 1
              ? {
                  runSwaps: lighterAfterCarry(state, date),
                  movesLifts: true,
                }
              : {}),
          },
          today === 0
            ? "put the long run on tomorrow"
            : "did Sunday’s long run on Monday"
        );
    }

    /** A week only some of the runs fit in, told to the app or not. */
    function cutTheWeek(
      crowded: NonNullable<PersonActions["crowdedWeeks"]>,
      date: string
    ): void {
      const claims = runSide!.claims(state, date);
      const cut = planCrowdedWeek(state.runDays ?? [], date, crowded.runs, {
        isDone: (id) => isRunDayComplete(id, claims),
        returning: false,
        easyFirst: keepsEasyFirst(state.runWeekHistory, weekOf(date)),
      });
      if (!cut) return;
      if (!crowded.atRandom) {
        send(
          date,
          {
            kind: "applyCrowdedWeek",
            expectedWeekNumber: state.weekNumber,
            expectedWeekKey: easeWeekKey(state) ?? weekOf(date),
            runDayIds: [...cut.out, ...cut.missed].map((run) => run.id),
          },
          `said the week is crowded. ${crowdedWeekLine(cut)}`
        );
        return;
      }
      // Its own draws, so the runner's days are the same either way.
      const draw = mulberry32(options.seed * 1009 + week);
      const runs = [...cut.kept, ...cut.out]
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((run) => ({ run, at: draw() }))
        .sort((a, b) => a.at - b.at);
      for (const { run } of runs.slice(crowded.runs))
        send(
          date,
          { kind: "transitionRunDay", runDayId: run.id, to: "skipped" },
          `skipped the ${run.template.id}`
        );
    }

    /** The plan's runs in a week, what Home counted, and the runner then. */
    function runWeek(week: number, from: string, to: string): RunWeekPlan {
      const side = runSide!;
      const claims = side.claims(state, to);
      const days = (state.runDays ?? [])
        .filter((rd) => rd.date && rd.date >= from && rd.date <= to)
        .sort((a, b) => (a.date! < b.date! ? -1 : a.date! > b.date! ? 1 : 0));
      const plan = state.runPlan;
      const raceDate = plan?.raceGoal?.targetDate;
      if (raceDate && plan?.phase !== "recovery")
        for (const rd of days)
          if (rd.date! > raceDate)
            fail(
              "after-race",
              rd.date!,
              `${rd.templateId}, after the race on ${raceDate}`
            );
      const distance = plan?.raceGoal?.distance;
      const [fast, slow] = trainingBands(side.runner.trueVdot()).easy;
      const easyPace = (fast + slow) / 2;
      const longs = days
        .map((rd) => rd.userOverride || rd.templateId)
        .filter((id) => runTypeOf(id) === "long");
      return {
        week,
        weekStart: from,
        planWeek: plan?.currentWeek ?? null,
        totalWeeks: plan?.totalWeeks ?? null,
        leadIn: !!plan?.leadInWeek && plan.leadInWeek === weekOf(from),
        phase:
          plan?.phase === "recovery"
            ? "recovery"
            : // Run24 (3): a plan with no race date has no phases.
              plan?.mode === "rolling"
              ? `rolling ${plan.rollingGoal ?? ""}`.trim()
              : plan?.currentWeek !== undefined &&
                  plan.totalWeeks !== undefined &&
                  distance
                ? getPhaseForWeek(
                    plan.currentWeek,
                    plan.totalWeeks,
                    distance as RaceDistance,
                    plan.shortBase
                  )
                : null,
        offered: runsOffered,
        plannedDates: days.map((rd) => rd.date!),
        planMinutes: days.reduce(
          (n, rd) =>
            n +
            runMinutesAtPace(
              rd.userOverride || rd.templateId,
              planEasyPace(profile, state)
            ),
          0
        ),
        plannedMinutes: days.reduce(
          (n, rd) =>
            n + plannedRunMinutes(rd.userOverride || rd.templateId, easyPace),
          0
        ),
        longKm: Math.max(0, ...longs.map((id) => runKmOf(id))),
        longMinutes: Math.max(
          0,
          ...longs.map((id) => plannedRunMinutes(id, easyPace))
        ),
        quality: days.filter((rd) =>
          ["tempo", "intervals"].includes(
            runTypeOf(rd.userOverride || rd.templateId)
          )
        ).length,
        planned: days.map(
          (rd) =>
            `${DAY_NAMES[parseLocalDate(rd.date!).getDay()]}:${rd.userOverride || rd.templateId}`
        ),
        counted: days.filter((rd) => {
          const claim = rd.id ? claims.get(rd.id) : undefined;
          return (
            !!claim &&
            (!!claim.claimedSavedRunId ||
              claim.manualCompleted ||
              claim.legacyCompleted)
          );
        }).length,
        trueVdot: side.runner.trueVdot(),
        fitnessMinutes: side.runner.fitnessMinutes(),
      };
    }

    /** One session, from Train's start to the saved workout. */
    function runSession(
      before: ProgramState,
      dayIndex: number,
      date: string,
      rest: Parameters<typeof estimateSessionMinutes>[1]
    ): { state: ProgramState; session: SessionDone | null } {
      const stored = before.workouts[dayIndex];
      const completionId = `${persona.name}-${String(options.seed)}-${date}`;
      const workoutId = liftWorkoutId("programme", completionId);
      // Train: the baseline is the stored day, and the completion context
      // its week, day and block (Program.tsx's props to WorkoutSession).
      // "Easier today" runs a lighter copy of the day and leaves the stored
      // one as it is (`buildEasierSession`).
      const actions = persona.actions;
      const easier =
        actions?.easierToday !== undefined &&
        lifter.chance(actions.easierToday);
      // Beside Sunday's long run its leg lifts are at half weight
      // (`sessionDayToday`).
      const beside =
        profile.weekSchedule !== undefined &&
        isLiftBesideCarried(before, date, profile.weekSchedule);
      const variant = easier
        ? { ...stored, exercises: buildEasierSession(stored, rest).exercises }
        : stored;
      let prescription = sessionPrescription(
        beside
          ? withLegsBesideCarried(variant, before.settings, stored)
          : variant,
        completionId,
        stored.exercises,
        answers.equipment
      );
      if (easier) season.events.push(`${date}: easier today`);
      // "Swap for today" from the exercise's menu (WorkoutSession's
      // `swapForToday`): the new movement in the lift's slot, from its own
      // last weight or a start from the planned lift's.
      const swap = actions?.swap;
      const swapAt =
        swap && week >= swap.fromWeek
          ? prescription.exercises.findIndex(
              (ex) => ex.exerciseId === swap.exerciseId
            )
          : -1;
      if (swap && swapAt >= 0) {
        const last = lastSetsByExercise(saved).get(swap.replacementId);
        const exercise = swappedForToday(
          prescription.exercises[swapAt],
          swap.replacementId,
          {
            lastWeight:
              (last &&
                followedWeight(
                  last.map((set) => ({ weight: set.weightKg }))
                )) ??
              undefined,
            ...(last
              ? {
                  lastSets: last.map(({ weightKg, ...set }) => ({
                    ...set,
                    weight: weightKg,
                  })),
                }
              : {}),
            loadContext: loadContextFrom(profile),
          }
        );
        prescription = {
          ...prescription,
          exercises: prescription.exercises.map((ex, k) =>
            k === swapAt ? exercise : ex
          ),
          swaps: [{ index: swapAt }],
        };
        season.events.push(
          `${date}: swapped ${swap.exerciseId} for ${swap.replacementId} today, at ${String(exercise.weight)} kg`
        );
      }
      const context = {
        weekNumber: before.weekNumber,
        dayIndex,
        dayIdentity: workoutCompletionDayIdentity(stored) ?? "",
        trainingBlockId: before.trainingBlock?.id,
        ...(before.liftWeekKey ? { liftWeekKey: before.liftWeekKey } : {}),
      };
      // Over its length by more than the fit allows (`FIT_TOLERANCE`).
      const minutes = estimateSessionMinutes(prescription.exercises, rest);
      if (minutes > season.sessionMinutes * (1 + FIT_TOLERANCE))
        fail(
          "over-time",
          date,
          `${stored.dayName}: ${String(minutes)} minutes of ${String(season.sessionMinutes)}`
        );
      // The workout screen's rows: the plan's, then where each set started
      // last time in that lift's slot (WorkoutSession, written out: it is
      // inline there; Train passes the plan's lifts, so it reads
      // `lastSetsBySlot`).
      const lastOf = lastSetsBySlot(
        saved,
        before.workouts.flatMap((d) => d.exercises)
      );
      const rows = buildInitialSetLogs(prescription.exercises).map(
        (exRows, i) => {
          const ex = prescription.exercises[i];
          const prior = lastOf(ex)?.map(({ weightKg, ...set }) => ({
            ...set,
            weight: weightKg,
          }));
          return startingSetRows(exRows, ex, prior);
        }
      );
      // Every weight the screen sets out is one the equipment comes in, and
      // a barbell's is no lighter than the bar (unless the plan's own is:
      // that is `below-bar`).
      rows.forEach((exRows, i) => {
        const ex = prescription.exercises[i];
        if (!isLoaded(ex)) return;
        const grid = loadGridFor(
          ex.exerciseId,
          before.settings?.smallPlates ?? false
        );
        const planned =
          stored.exercises.find((p) => p.instanceId === ex.instanceId)
            ?.weight ?? ex.weight;
        for (const row of exRows) {
          if (row.type !== "working" || !(row.weight > 0)) continue;
          const offGrid =
            Math.abs(grid.nearest(row.weight) - row.weight) > 1e-6;
          const underBar =
            isBarbell(ex.exerciseId) &&
            row.weight < BAR_KG &&
            !(planned < BAR_KG);
          if (offGrid || underBar) {
            fail(
              "session-off-grid",
              date,
              `${stored.dayName} ${ex.exerciseId}${easier ? " (easier today)" : ""}: ${String(row.weight)} kg${underBar ? ", under the bar" : ""}`
            );
            break;
          }
        }
      });

      lifter.startDay();
      const lifts: Omit<LiftDone, "outcome">[] = [];
      const setLogs = rows.map((exRows, i) => {
        const ex: ProgramExercise = prescription.exercises[i];
        const bodyweight = isBodyweightExerciseId(ex.exerciseId);
        const timed = ex.repUnit === "seconds";
        lifter.meet({
          exerciseId: ex.exerciseId,
          movementCategory: ex.movementCategory,
          weight: ex.weight,
          reps: ex.reps,
          bodyweight: bodyweight || timed,
        });
        let working = exRows.filter((r) => r.type === "working");
        const grid = loadGridFor(
          ex.exerciseId,
          before.settings?.smallPlates ?? false
        );
        if (
          persona.calibrates &&
          isLoaded(ex) &&
          ex.weight > 0 &&
          !met.has(slotOf(ex)) &&
          working.length > 0
        ) {
          const known = lifter.knownWorkingWeight(
            ex.exerciseId,
            working[0].reps,
            2
          );
          const load = known === null ? null : grid.nearest(known);
          if (load !== null && load > working[0].weight) {
            working = working.map((r) => ({ ...r, weight: load }));
            season.events.push(
              `${date}: loaded ${ex.exerciseId} at ${String(load)} kg (plan ${String(ex.weight)})`
            );
          }
        }
        met.add(slotOf(ex));
        // The plan waiting for a heavier weight (its next step too big to
        // take on its own, so the rep target has stretched): someone who
        // picks it up loads the next weight on the grid.
        if (
          persona.picksUpHeavier &&
          isLoaded(ex) &&
          ex.weight > 0 &&
          working.length > 0
        ) {
          const stretched =
            automaticStepUp(grid, ex.weight) === null &&
            ex.reps > (ex.repRangeMax ?? ex.reps);
          if (stretched && working[0].weight === ex.weight) {
            const heavier = grid.above(ex.weight);
            working = working.map((r) => ({ ...r, weight: heavier }));
            season.events.push(
              `${date}: picked up ${String(heavier)} kg for ${ex.exerciseId} (plan ${String(ex.weight)} × ${String(ex.reps)})`
            );
          }
        }
        // Taking weight off goes down the equipment's own weights, and never
        // below an empty bar.
        const lighter = (w: number) => {
          const down = grid.below(w);
          return isBarbell(ex.exerciseId) && down < BAR_KG ? w : down;
        };
        const sets = lifter.performLift(
          {
            exerciseId: ex.exerciseId,
            movementCategory: ex.movementCategory,
            bodyweight,
            timed,
          },
          working,
          completionId,
          lighter
        );
        const firstLighter = sets.find(
          (set, k) => set.weight < working[k].weight
        );
        if (firstLighter)
          season.events.push(
            `${date}: took ${ex.exerciseId} down to ${String(firstLighter.weight)} kg (plan ${String(ex.weight)} × ${String(ex.reps)})`
          );
        const done = sets.filter((set) => set.completed);
        lifts.push({
          exerciseId: ex.exerciseId,
          slot: slotOf(ex),
          movementCategory: ex.movementCategory,
          planned: ex.weight,
          weight: followedWeight(done) ?? working[0]?.weight ?? ex.weight,
          targetReps: working[0]?.reps ?? ex.reps,
          weights: sets.map((set) => set.weight),
          reps: sets.map((set) => set.reps),
          rir: sets.map((set) => set.rir),
          setsDone: done.length,
          trueMax: lifter.trueMax(ex.exerciseId),
          loggedMax: Math.max(
            0,
            ...done.map((set) => epley1RMExact(set.weight, set.reps))
          ),
        });
        let k = 0;
        return exRows.map((row) => {
          if (row.type !== "working") return { ...row, completed: true };
          const set = sets[k++];
          return {
            ...row,
            weight: set.weight,
            reps: set.reps,
            completed: set.completed,
          };
        });
      });

      // Finish: its questions about today's swaps that had a set done
      // (`decideSwaps`), then the save.
      for (;;) {
        const { prescription: settled, question } = finishSwaps(
          prescription,
          (k) =>
            (setLogs[k] ?? []).some(
              (set) => set.completed && set.type !== "warmup"
            ),
          saved
        );
        prescription = settled;
        if (!question || !swap) break;
        const keep =
          question.kind === "plan" ? swap.changesPlan === true : swap.keep;
        prescription = answerSwaps(prescription, question, keep);
        if (question.kind === "plan")
          season.events.push(
            `${date}: asked to change the plan, and ${keep ? `put ${swap.replacementId} in it` : `kept ${swap.exerciseId}`}`
          );
      }
      const completionLogs = toCompletionSetLogs(setLogs);
      // A long or hard run in the 24 hours before the start
      // (`useHardRunBefore`) rides the finish (Lift4 (14)).
      const afterHardRun = runSide?.hardRunBefore(Date.now()) ?? false;
      const progression = toSessionProgression({
        completionId,
        date,
        prescription,
        setLogs: completionLogs,
        ...(easier ? { sessionVariant: "easier_today" as const } : {}),
        ...(afterHardRun && !options.hardRunMissCountsFull
          ? { afterHardRun: true }
          : {}),
      });
      const current = before.workouts[dayIndex];
      const lands =
        before.weekNumber === context.weekNumber &&
        before.trainingBlock?.id === context.trainingBlockId &&
        workoutCompletionDayIdentity(current) === context.dayIdentity &&
        !(current.completed && current.completedWorkoutId !== workoutId);
      if (!lands) {
        fail("not-landed", date, stored.dayName);
        return { state: before, session: null };
      }
      const after: ProgramState = {
        ...markDayDone(
          progression
            ? applySessionProgression(before, dayIndex, progression)
            : before,
          dayIndex,
          workoutId
        ),
        updatedAt: Date.now(),
      };
      saved.unshift({
        id: workoutId,
        date,
        exercises: liftWorkoutExercises(
          prescription.exercises,
          completionLogs,
          undefined,
          undefined,
          prescription.progressionBaseline
        ),
        // The completion the save records (`saveProgrammeCompletion`): the
        // slot each lift filled, which `lastSetsBySlot` reads.
        ...(progression
          ? {
              programmeCompletion: {
                context: {
                  ...context,
                  progression: storeSessionProgression(progression),
                },
                policy: {
                  settings: before.settings,
                  trainingBlock: before.trainingBlock,
                },
                committedExercises: [],
              } as SavedProgrammeCompletion,
            }
          : {}),
      });
      const was = new Map(stored.exercises.map((ex) => [slotOf(ex), ex]));
      const next = new Map(
        after.workouts[dayIndex].exercises.map((ex) => [slotOf(ex), ex])
      );
      // A swapped slot follows its own rule (Lift4 (11)): not kept, the
      // planned lift stays as it was; kept, the new one starts from today.
      const swapped = new Set((prescription.swaps ?? []).map((e) => e.index));
      for (const [k, l] of lifts.entries()) {
        if (swapped.has(k)) continue;
        const plan = was.get(l.slot);
        const now = next.get(l.slot);
        if (!plan || !now || !isLoaded(plan) || !(plan.weight > 0)) continue;
        const why = unexplainedChange(
          plan,
          now,
          l.weight,
          l.reps.filter((_, k) => Math.abs(l.weights[k] - l.weight) < 0.01),
          // Light by design, so a weight can rise and never come down
          // (Lift4 (8)): a lighter week's session, or an easier one.
          before.currentPhase === "deload"
            ? "a lighter week"
            : easier
              ? "an easier session"
              : isLighterForTheDay(prescription.exercises[k], plan)
                ? "a session beside the long run"
                : false,
          loadGridFor(plan.exerciseId, before.settings?.smallPlates ?? false)
        );
        if (why)
          fail(
            "unexplained",
            date,
            `${stored.dayName} ${plan.exerciseId}: ${why}`
          );
      }
      // A progression rule the app doesn't have, for a measured comparison:
      // each lift the session trained goes where it says, from where the
      // app's rules (held to their sheet above) left it.
      let varied = after;
      if (varyProgression) {
        const bySlot = new Map(lifts.map((l, k) => [l.slot, { l, k }]));
        const lighter = before.currentPhase === "deload" || easier;
        const smallPlates = before.settings?.smallPlates ?? false;
        varied = {
          ...after,
          workouts: after.workouts.map((d, i) =>
            i !== dayIndex
              ? d
              : {
                  ...d,
                  exercises: d.exercises.map((now) => {
                    const done = bySlot.get(slotOf(now));
                    const plan = was.get(slotOf(now));
                    if (!done || !plan || swapped.has(done.k)) return now;
                    const { l } = done;
                    return varyProgression({
                      date,
                      before: plan,
                      after: now,
                      lifted: l.weight,
                      reps: l.reps.filter(
                        (_, k) => Math.abs(l.weights[k] - l.weight) < 0.01
                      ),
                      lighter,
                      smallPlates,
                      plan: after,
                    });
                  }),
                }
          ),
        };
      }
      const moved =
        varied === after
          ? next
          : new Map(
              varied.workouts[dayIndex].exercises.map((ex) => [slotOf(ex), ex])
            );
      return {
        state: varied,
        session: {
          date,
          dayIndex,
          dayName: stored.dayName,
          weekNumber: before.weekNumber,
          phase: before.currentPhase,
          minutes,
          ...(afterHardRun ? { afterHardRun: true } : {}),
          lifts: lifts.map((l) => {
            const plan = was.get(l.slot);
            return {
              ...l,
              outcome: plan
                ? outcomeOf(plan, moved.get(l.slot), l.weight)
                : "hold",
            };
          }),
        },
      };
    }
  } finally {
    vi.useRealTimers();
    restoreIds();
  }
}
