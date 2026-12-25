/**
 * The run side of a simulated day, through the app's own code and the
 * server's, in the order they run (training-engine prompt, Phase 2):
 *
 *   the server's morning: the race sweep (`decideReconciliationActions`,
 *   daily at 04:00 UTC) and, on Mondays, the fell-behind check
 *   (`decideFellBehindFlag`) → the layoff class the rollover is given
 *   (`layoffFromRuns`, over the 20 latest runs as `fetchRecentLayoff` reads
 *   them) → Home's claim map (`claimableRuns`, `claimMapFor`) → the run
 *   Home's card starts, as the run screen sets it out (`computePlanMetadata`
 *   with Run.tsx's inputs, `finalisePlanMetadata` at Start) → the virtual
 *   runner → the saved run (`runDocument`, read back by `parseSavedRun`) →
 *   the server's recovery entry on the new run (`decideRecoveryEntry`). A
 *   benchmark the app derives from a race or a tempo's work (Pgm8 R1,
 *   `resolveAutoDerive`, the Programme page's own policy) lands pending, as
 *   that page saves it.
 *
 * Where the app does a step inline (the run screen, the server's workers),
 * it is written out here and named. The server's sweep runs in the morning
 * of each simulated local day, before the app opens: true in Europe, a
 * simplification further east and west, kept so a day happens in the same
 * order in every time zone.
 */
import { createRequire } from "node:module";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { getNutritionPhase } from "@/lib/nutritionPhase";
import { isHardRun } from "@/lib/hybridGuidance";
import { claimableRuns, claimMapFor } from "@/lib/runClaims";
import { runDocument, type FinishedRun } from "@/lib/runCompletion";
import {
  paceTableFromFitness,
  prescriptivePaceTableFromFitness,
  trainingBands,
  vdotFromRace,
  type BenchmarkEffort,
  type PaceBand,
  type RunIntensity,
} from "@/lib/runPaces";
import {
  computePlanMetadata,
  finalisePlanMetadata,
  type RunPlanMetadata,
  type RunPlanPrefill,
  runTemplateIdOf,
} from "@/lib/runPlanMetadata";
import { asksRanAll } from "@/features/program/ranAllOfIt";
import type { RanAll } from "@/types/run";
import { parseSavedRun, type SavedRun } from "@/lib/savedRuns";
import type { PaceVerdict } from "@/lib/paceVerdict";
import { plannedRunVerdict, workPaceSeconds } from "@/lib/plannedRunVerdict";
import { isWorkSegment, pinnedWorkPace } from "@/lib/runSegments";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import type { ClaimState } from "@/lib/scheduledRunCompletion";
import { RUN_TEMPLATES, type RunTemplate } from "@/lib/workoutTemplates";
import { DEFAULT_CONFIG } from "@/components/run/runConfigDefaults";
import { runMinutesAtPace } from "@/features/program/planShape";
import { resolveAutoDerive } from "@/hooks/useRunFitnessAutoDerive";
import {
  datedRuns,
  RECENT_RUN_SCAN_LIMIT,
} from "@/features/program/fetchRecentLayoff";
import {
  layoffFromRuns,
  LONGEST_RECENT_RUN_DAYS,
  type DatedRun,
  type LayoffClass,
} from "@/features/program/layoffDetection";
import type {
  ProgramState,
  RoadRaceDistance,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import { getWeeklyRunTarget } from "@/lib/scheduleUtils";
import {
  isRunningBaseline,
  type RunningBaseline,
} from "@/features/program/runningBaseline";
import { buildPlan } from "@/features/program/planBuilder";
import { profileNewRunnerUntil } from "@/features/program/newRunner";
import { newRaceStart } from "@/features/program/runningStartDraft";
import { usualRunning } from "@/features/program/usualRunning";
import {
  climbEffortFactor,
  isRoadDistance,
  isTrailRace,
} from "@/features/program/runPlanTiming";
import {
  BASE_RUNNER,
  VirtualRunner,
  type RunDone,
  type RunnerSetup,
  type RunnerVariant,
  type RunSegment,
} from "./runner";

/* The server's own rules, from the modules its workers call. */
const requireServer = createRequire(import.meta.url);
const raceServer = requireServer(
  "../../../functions/lib/raceReconciliation"
) as {
  decideReconciliationActions: (
    profile: unknown,
    programState: unknown,
    savedRunsForRaceDate: unknown[],
    nowMs: number
  ) => {
    payload: { runDays?: ScheduledRunDay[]; runPlan?: object } | null;
    profilePayload: Partial<UserProfile> | null;
    noShowWritten: boolean;
    recoveryCleared: boolean;
    noShowCleared: boolean;
  };
  decideRecoveryEntry: (
    profile: unknown,
    programState: unknown,
    savedRun: unknown
  ) =>
    | { write: false }
    | {
        write: true;
        payload: { runPlan: NonNullable<ProgramState["runPlan"]> };
        recoveryEndDate: string;
      };
};
const fellBehindServer = requireServer(
  "../../../functions/lib/fellBehindWeek"
) as {
  priorWeekUtcRange: (nowMs: number) => {
    weekStart: string;
    weekEnd: string;
    weekKey: string;
  };
  decideFellBehindFlag: (
    profile: unknown,
    programState: unknown,
    priorWeekRuns: unknown[],
    priorWeekKey: string
  ) => { action: "set" | "clear" | "noop"; payload?: Record<string, unknown> };
};

/** How a person runs, as the simulator puts them through the plan. */
export interface RunHabits {
  runner: RunnerSetup;
  /** Share of the planned runs Home offers that they go out for. */
  runShare: number;
  /** A race they enter in Settings before the first run. */
  benchmark?: { distanceM: number; timeS: number };
  /** A finish time they set for their race in Settings, seconds. */
  goalTimeS?: number;
  /** They accept a benchmark the app derives from their runs. */
  acceptsDerived?: boolean;
  /** Running with no plan: the weekdays (0 = Sunday) and minutes. */
  freeRuns?: readonly { day: number; minutes: number }[];
  /** What they say to "Did you run all of it?" after a run-walk session:
   *  "Yes" unless named. */
  ranAll?: RanAll;
  /** C2: on the first morning of season week `week` they save another race
   *  in the run plan editor, on the Sunday `inWeeks` weeks on. */
  newRace?: { week: number; distance: RoadRaceDistance; inWeeks: number };
}

/** One run, as done and as the app took it. */
export interface RunRecord {
  date: string;
  /** The plan's session, or "free" for a run the plan didn't set. */
  templateId: string;
  type: string;
  done: RunDone;
  /** Home counted it on its planned day. */
  counted: boolean;
  /** The runner's longest run of the 30 days before, km (the single-run
   *  guard's yardstick). */
  longestBefore: number;
  /** The runner's true VDOT that morning. */
  trueVdot: number;
  /** The easy band the run screen prescribed, if any, and the runner's
   *  own (s/km, fast end first). */
  prescribedEasy: PaceBand | null;
  ownEasy: PaceBand;
  /** A race's finish time, seconds. */
  raceTimeS?: number;
  /** The server entered recovery on this run. */
  recovery?: string;
  /** What the run summary said of its pace, saved on the run
   *  (`paceVerdictTone`), or null for a run it doesn't judge. */
  verdict: PaceVerdict["tone"] | null;
}

/** The race distances' lengths, metres. */
const RACE_M = {
  "5k": 5000,
  "10k": 10000,
  half: 21097.5,
  marathon: 42195,
  // Run26 (2): the ultras.
  "50k": 50000,
  "50mi": 80467,
  "100k": 100000,
};

/** The intensity a race is run at, for the runner's bands. An ultra is run
 *  at an easy effort. */
const RACE_INTENSITY: Record<keyof typeof RACE_M, RunIntensity> = {
  "5k": "interval",
  "10k": "interval",
  half: "threshold",
  marathon: "marathon",
  "50k": "easy",
  "50mi": "easy",
  "100k": "easy",
};

const day = (date: string, n: number) =>
  localDateString(addLocalDays(parseLocalDate(date), n));

/** 04:00 UTC on `date`'s calendar day: the race sweep's hour. */
const sweepMs = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 4);
};

const templateOf = (id: string): RunTemplate | undefined =>
  RUN_TEMPLATES.find((t) => t.id === id);

/**
 * The seconds a race of `distanceM` takes at `vdot`: the app's own
 * Daniels–Gilbert equation (`vdotFromRace`), solved for time. A marathon
 * also takes Vickers & Vertosick's low-volume correction (running-evidence
 * §6.7 item 7): equivalents are optimistic for recreational marathoners,
 * the more so the fewer kilometres they run.
 */
export function raceTimeS(
  vdot: number,
  distanceM: number,
  weeklyKm: number
): number {
  let lo = distanceM / 10; // 10 m/s
  let hi = distanceM; // 1 m/s
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (vdotFromRace(distanceM, mid) > vdot) lo = mid;
    else hi = mid;
  }
  const equivalent = (lo + hi) / 2;
  if (distanceM < 40000) return equivalent;
  // Vickers Model 1 from the VDOT-equivalent half, speeds in m/s.
  const half = raceTimeS(vdot, 21097.5, weeklyKm);
  const riegel = distanceM / (half * Math.pow(distanceM / 21097.5, 1.07));
  const speed =
    0.16018617 + 0.83076202 * riegel + 0.06423826 * (weeklyKm / 1.609 / 10);
  return Math.max(equivalent, distanceM / speed);
}

/** A segment's intensity, from its type and the session's. A long run's
 *  race-pace blocks (Run24 (5)) are run at their race's. */
function segmentIntensity(
  sessionType: string,
  segmentType: string,
  race: keyof typeof RACE_M | null,
  blocksRace: keyof typeof RACE_M | null = null
): RunIntensity {
  if (segmentType === "hard")
    return sessionType === "intervals" ? "interval" : "repetition";
  if (segmentType === "moderate") {
    if (sessionType === "long" && blocksRace) return RACE_INTENSITY[blocksRace];
    if (sessionType === "long" && race) return RACE_INTENSITY[race];
    return "threshold";
  }
  return "easy";
}

/**
 * The session as the runner runs it: the run screen's segments when it sets
 * them out, else its distance or time target, else the session's nominal
 * length, all at the session's intensity. A race is run at the runner's
 * race pace for the day.
 */
export function sessionSegments(
  prefill: RunPlanPrefill,
  template: RunTemplate | undefined,
  race: keyof typeof RACE_M | null,
  racePace: number | null
): RunSegment[] {
  const type = template?.type ?? prefill.activityType ?? "easy";
  if (type === "race" && race && racePace !== null)
    return [
      {
        intensity: RACE_INTENSITY[race],
        km: RACE_M[race] / 1000,
        pace: racePace,
      },
    ];
  if (prefill.segments?.length)
    return prefill.segments.map((seg) => ({
      intensity: segmentIntensity(
        type,
        seg.type,
        race,
        template?.config.racePaceBlocks?.race ?? null
      ),
      ...(seg.target.kind === "duration"
        ? { minutes: seg.target.seconds / 60 }
        : { km: seg.target.meters / 1000 }),
      ...(seg.paceTarget ? { pace: seg.paceTarget } : {}),
    }));
  const target = prefill.target;
  if (target?.type === "distance" && target.value)
    return [{ intensity: "easy", km: target.value / 1000 }];
  if (target?.type === "time" && target.value)
    return [{ intensity: "easy", minutes: target.value / 60 }];
  const minutes = template?.estimatedDuration ?? 30;
  return [
    {
      intensity: type === "tempo" ? "threshold" : "easy",
      minutes,
      ...(target?.type === "pace" && target.value
        ? { pace: target.value }
        : {}),
    },
  ];
}

/**
 * The minutes a planned session takes at `easyPace`: a distance at that
 * pace, a set time, or the session's own estimate. The app's own function
 * (`runMinutesAtPace`), which the plan's shape draws with.
 */
export function plannedRunMinutes(
  templateId: string,
  easyPace: number
): number {
  return runMinutesAtPace(templateId, easyPace);
}

/**
 * The longest stretch of running a planned session asks for, minutes: a
 * run-walk session's longest run between its walks, else the whole session.
 */
export function longestRunMinutes(
  templateId: string,
  easyPace: number
): number {
  const runWalk = templateOf(templateId)?.config.runWalk;
  if (runWalk) return Math.max(0, ...runWalk.runSecs) / 60;
  return plannedRunMinutes(templateId, easyPace);
}

/**
 * The running starting point a persona gives at setup (R5), as Onboarding
 * builds it: someone who runs already (an occasional or a regular runner),
 * setting up a race, gives their minutes in a usual week and their longest
 * run lately, and the plan starts there. Their longest run is the one the
 * runner model arrives with (`VirtualRunner`): the persona's own, else a
 * third of the week's minutes, at their easy pace. Null for anyone else:
 * someone new to running starts with the run-walk weeks.
 */
export function runnerStartingPoint(
  persona: {
    answers: {
      runFrequency?: string;
      runMode?: string;
      rollingGoal?: string | null;
    };
    running?: RunHabits;
  },
  confirmedAt: string
): RunningBaseline | null {
  const runner = persona.running?.runner;
  const frequency = persona.answers.runFrequency;
  // Setup asks it with a race, and with a plan with no race date (Run24 (3)).
  if (
    !runner ||
    (persona.answers.runMode !== "race_prep" && !persona.answers.rollingGoal) ||
    (frequency !== "occasional" && frequency !== "regular")
  )
    return null;
  const [fast, slow] = trainingBands(runner.vdot).easy;
  const longest = runner.longestRunKm
    ? (runner.longestRunKm * (fast + slow)) / 2 / 60
    : runner.weeklyMinutes / 3;
  const longestRunMinutes = Math.min(300, Math.max(10, Math.round(longest)));
  return {
    version: 1,
    experience: frequency === "regular" ? "regular" : "building",
    weeklyMinutes: Math.max(
      longestRunMinutes,
      Math.round(runner.weeklyMinutes)
    ),
    longestRunMinutes,
    confirmedAt,
    source: "self_reported",
  };
}

/** The recent race a persona types at setup, which sizes their plan from its
 *  first week as Onboarding's does: a 5K to a marathon since C1. */
export function setupRecentRace(habits: RunHabits | undefined) {
  const benchmark = habits?.benchmark;
  if (!benchmark) return null;
  const vdot = vdotFromRace(benchmark.distanceM, benchmark.timeS);
  return { benchmark, vdot: Math.round(vdot * 10) / 10 };
}

/** A session's type, from the catalogue. */
export const runTypeOf = (templateId: string) =>
  templateOf(templateId)?.type ?? "free";

/** A session's planned distance, km, when it has one. */
export const runKmOf = (templateId: string) =>
  templateOf(templateId)?.config.targetDistanceKm ?? 0;

const paceText = (s: number) =>
  `${String(Math.floor(Math.round(s) / 60))}:${String(Math.round(s) % 60).padStart(2, "0")}`;

/** The finish screen's run: no trace, the distance and time as run. */
function finishedRun(
  done: RunDone,
  prefill: RunPlanPrefill,
  planMetadata: RunPlanMetadata,
  verdict: PaceVerdict | null,
  workPortion: FinishedRun["workPortion"],
  ranAll: RanAll
): FinishedRun {
  return {
    points: [],
    distance: done.km * 1000,
    elapsed: done.minutes * 60,
    avgPaceSeconds: done.pace,
    calories: 0,
    elevationGain: 0,
    splits: [],
    runConfig: {
      ...DEFAULT_CONFIG,
      ...(prefill.activityType
        ? {
            activityType:
              prefill.activityType as typeof DEFAULT_CONFIG.activityType,
          }
        : {}),
      target: prefill.target ?? DEFAULT_CONFIG.target,
      ...(prefill.intervals ? { intervals: prefill.intervals } : {}),
      ...(prefill.segments ? { segments: prefill.segments } : {}),
      planMetadata,
    },
    intervalData: prefill.intervals,
    notes: "",
    relativeEffort: null,
    ...(asksRanAll(runTemplateIdOf(planMetadata), false) ? { ranAll } : {}),
    paceVerdictTone: verdict?.tone ?? null,
    isInvalid: false,
    invalidReason: null,
    routeQuality: null,
    workPortion,
    shoeId: null,
    bestEfforts: [],
  };
}

/** A derived benchmark's effort, for the trace. */
function effortText(effort: BenchmarkEffort): string {
  if (effort.kind === "race")
    return `a race, ${(effort.distanceM / 1000).toFixed(1)} km in ${paceText(effort.timeS)}`;
  const what =
    effort.kind === "intervals" ? "intervals' repeats" : "a tempo's work";
  return `${what}, ${paceText(effort.timeS)} at ${paceText((effort.timeS / effort.distanceM) * 1000)} /km`;
}

type RunDoc = ReturnType<typeof runDocument>;

/** The run side of one person's season. */
export class RunSide {
  readonly runner: VirtualRunner;
  /** Saved runs, newest first, as the app reads them. */
  readonly saved: SavedRun[] = [];
  /** The same runs as stored: what the server reads. */
  private readonly docs: RunDoc[] = [];
  readonly records: RunRecord[] = [];
  readonly events: string[] = [];
  private count = 0;

  readonly name: string;
  readonly habits: RunHabits;

  constructor(
    name: string,
    habits: RunHabits,
    seed: number,
    variant: RunnerVariant = BASE_RUNNER
  ) {
    this.name = name;
    this.habits = habits;
    this.runner = new VirtualRunner(habits.runner, seed, variant);
  }

  /** What is on their profile before the first run: the race result setup
   *  took (`runFitness`, manual) and the goal time for their race they enter
   *  in Settings (`raceGoal.targetTimeS`). */
  settings(profile: UserProfile, date: string): UserProfile {
    const { goalTimeS } = this.habits;
    const recentRace = setupRecentRace(this.habits);
    if (goalTimeS && profile.raceGoal)
      profile = {
        ...profile,
        raceGoal: { ...profile.raceGoal, targetTimeS: goalTimeS },
      };
    if (!recentRace) return profile;
    return {
      ...profile,
      runFitness: {
        ...recentRace,
        source: "manual",
        updatedAt: `${date}T12:00:00.000Z`,
        pendingConfirmation: false,
      },
    };
  }

  /**
   * The server's morning: the race sweep on every day, and the
   * fell-behind check on a Monday. Each applies its write as Firestore
   * would: run days replaced, the run plan and the profile merged.
   */
  serverMorning(
    state: ProgramState,
    profile: UserProfile,
    date: string
  ): { state: ProgramState; profile: UserProfile } {
    const nowMs = sweepMs(date);
    const raceDate = state.runPlan?.raceGoal?.targetDate;
    const raceDay = this.docs.filter((doc) => doc.date === raceDate);
    const sweep = raceServer.decideReconciliationActions(
      profile,
      state,
      raceDay,
      nowMs
    );
    if (sweep.payload) {
      state = {
        ...state,
        ...(sweep.payload.runDays ? { runDays: sweep.payload.runDays } : {}),
        ...(sweep.payload.runPlan
          ? {
              runPlan: {
                ...state.runPlan,
                ...sweep.payload.runPlan,
              } as ProgramState["runPlan"],
            }
          : {}),
      };
    }
    if (sweep.profilePayload) profile = { ...profile, ...sweep.profilePayload };
    if (sweep.noShowWritten)
      this.events.push(`${date}: server marked the race a no-show`);
    if (sweep.recoveryCleared)
      this.events.push(`${date}: server ended recovery`);
    if (sweep.noShowCleared)
      this.events.push(
        `${date}: server returned the no-show race to ${String(profile.runMode)}`
      );

    if (parseLocalDate(date).getDay() === 1) {
      const range = fellBehindServer.priorWeekUtcRange(nowMs + 3600 * 1000);
      const prior = this.docs.filter(
        (doc) => doc.date >= range.weekStart && doc.date <= range.weekEnd
      );
      const flag = fellBehindServer.decideFellBehindFlag(
        profile,
        state,
        prior,
        range.weekKey
      );
      if (flag.action === "set") {
        state = { ...state, ...flag.payload };
        this.events.push(
          `${date}: server flagged the week of ${range.weekKey} as fallen behind`
        );
      } else if (flag.action === "clear") {
        state = { ...state, ...flag.payload };
      }
    }
    return { state, profile };
  }

  /** The layoff class the rollover is given, as `fetchRecentLayoff` reads
   *  it: the 20 latest saved runs. */
  layoff(date: string): LayoffClass {
    return layoffFromRuns(this.recentRuns(), date);
  }

  /** The latest saved runs as `fetchRecentRunning` reads them, which the
   *  layoff comes from and a running starting point climbs from. */
  recentRuns(): DatedRun[] {
    return datedRuns(this.saved.slice(0, RECENT_RUN_SCAN_LIMIT));
  }

  /**
   * C2: another race saved in the run plan editor (`RunPlanSettings`), with
   * what its save hands `buildPlan` for a race: the person's own running
   * where the race starts a block of its own (`newRaceStart`), the runs of
   * the last 30 days, and the lifts as they stand.
   */
  saveNewRace(
    state: ProgramState,
    profile: UserProfile,
    date: string,
    race: NonNullable<RunHabits["newRace"]>
  ): { state: ProgramState; profile: UserProfile } {
    const goal = {
      distance: race.distance,
      targetDate: day(localWeekKey(parseLocalDate(date)), 7 * race.inWeeks - 1),
    };
    const given = isRunningBaseline(profile.runningBaseline)
      ? profile.runningBaseline
      : null;
    const start =
      given &&
      newRaceStart({
        usual: usualRunning(datedRuns(this.saved), date, state.runPlan, state),
        given,
        runPlan: state.runPlan,
        goal,
        today: date,
      });
    const plan = buildPlan({
      primaryGoal: profile.primaryGoal ?? "general",
      nutritionPhase: getNutritionPhase(profile),
      experience: profile.experience ?? "beginner",
      previousExperience: profile.experience ?? "beginner",
      bodyweightKg: profile.weightKg,
      sex: profile.sex,
      liftDays: profile.weeklyWorkoutsTarget ?? 0,
      preferredSplit:
        !profile.preferredSplit || profile.preferredSplit === "auto"
          ? "full_body"
          : profile.preferredSplit,
      runMode: "race_prep",
      weeklyRunDays: getWeeklyRunTarget(profile) || 3,
      recentLayoff: this.layoff(date),
      recentRuns: datedRuns(this.saved).filter(
        (run) => run.date! > day(date, -LONGEST_RECENT_RUN_DAYS)
      ),
      newRunnerUntil: profileNewRunnerUntil(profile),
      weekSchedule: profile.weekSchedule,
      runFitness: profile.runFitness ?? null,
      runningBaseline: start ?? given,
      raceGoal: goal,
      equipment: profile.equipment ?? "full_gym",
      injuries: profile.injuries ?? [],
      ...(profile.raceLegTrim === undefined
        ? {}
        : { raceLegTrim: profile.raceLegTrim }),
      currentDate: date,
      existingState: state,
      preserveHistory: true,
    });
    this.events.push(
      `${date}: saved a ${goal.distance} on ${goal.targetDate}, from ${
        start
          ? `their last block (${String(start.weeklyMinutes)} min a week, longest ${String(start.longestRunMinutes)} min)`
          : "the running they gave"
      }`
    );
    return {
      state: plan.programState,
      profile: { ...profile, ...plan.profileUpdates } as UserProfile,
    };
  }

  /** Home's claim map. */
  claims(state: ProgramState, date: string): Map<string, ClaimState> {
    return claimMapFor(
      state.runDays ?? [],
      claimableRuns(this.saved),
      state.manualCompletions ?? {},
      date
    );
  }

  /**
   * The benchmark the Programme page derives (`useRunFitnessAutoDerive`),
   * through its own policy (`resolveAutoDerive`): from a race or a tempo's
   * work among the runs of the last 90 days (Pgm8 R1), saved pending. A
   * person who accepts it confirms it in Settings.
   */
  deriveBenchmark(profile: UserProfile, date: string): UserProfile {
    if (profile.runFitness?.pendingConfirmation && this.habits.acceptsDerived) {
      this.events.push(`${date}: accepted the derived benchmark`);
      return {
        ...profile,
        runFitness: { ...profile.runFitness, pendingConfirmation: false },
      };
    }
    const since = parseLocalDate(day(date, -90)).getTime();
    const next = resolveAutoDerive(
      profile.runFitness,
      this.saved.filter((run) => run.completedAt.getTime() >= since),
      new Date(`${date}T12:00:00.000Z`)
    );
    if (!next) return profile;
    this.events.push(
      next.effort && next.runFitness
        ? `${date}: the app derived a benchmark from ${effortText(next.effort)} (VDOT ${(next.runFitness.vdot ?? 0).toFixed(1)}, true ${this.runner.trueVdot().toFixed(1)})`
        : `${date}: the app cleared a benchmark no effort supports`
    );
    return { ...profile, runFitness: next.runFitness };
  }

  /** Whether a long or hard run finished in the 24 hours before `startMs`
   *  (`useHardRunBefore`). */
  hardRunBefore(startMs: number): boolean {
    return this.saved.some((run) => {
      const finished = run.completedAt.getTime();
      return (
        finished <= startMs &&
        startMs - finished <= 86_400_000 &&
        isVolumeEligible(run) &&
        isHardRun(run)
      );
    });
  }

  /** The runner's mean weekly kilometres over the eight weeks before
   *  `date`. */
  weeklyKm(date: string): number {
    const from = day(date, -56);
    return (
      this.records
        .filter((r) => r.date >= from && r.date < date)
        .reduce((n, r) => n + r.done.km, 0) / 8
    );
  }

  /**
   * One run: the planned session Home's card starts, or a free run. The
   * run screen sets it out with Run.tsx's inputs, the runner runs it, and
   * the saved run goes to the server's recovery check.
   */
  run(
    state: ProgramState,
    profile: UserProfile,
    date: string,
    runDay: ScheduledRunDay | null,
    options: { afterHeavyLegs: boolean; freeMinutes?: number }
  ): { state: ProgramState; record: RunRecord } {
    const templateId = runDay ? runDay.userOverride || runDay.templateId : null;
    const raceGoal = profile.raceGoal ?? null;
    // Run.tsx's prescription, written out: it is inline there.
    const { metadata, prefill } = computePlanMetadata({
      displayUnit: "km",
      profileRunMode: profile.runMode,
      todayDayIndex: parseLocalDate(date).getDay(),
      todayDate: date,
      runPlan: state.runPlan,
      runDays: state.runDays,
      urlTemplateId: templateId,
      urlType: null,
      urlScheduledRunId: runDay?.id ?? null,
      paceTable: prescriptivePaceTableFromFitness(profile.runFitness ?? null),
      // Run26 (2): an ultra or a race over hills has no race pace.
      raceTarget:
        raceGoal?.targetTimeS &&
        isRoadDistance(raceGoal.distance) &&
        !isTrailRace(raceGoal)
          ? {
              distance: raceGoal.distance,
              targetTimeS: raceGoal.targetTimeS,
              currentVdot:
                paceTableFromFitness(profile.runFitness ?? null)?.vdot ?? null,
            }
          : null,
    });
    const template = templateId ? templateOf(templateId) : undefined;
    const race =
      template?.type === "race" && raceGoal
        ? (raceGoal.distance as keyof typeof RACE_M)
        : null;
    this.runner.startDay();
    const vdot = this.runner.dayVdot();
    // Run26 (2): a race over hills takes longer by its km-effort, as the
    // plan's own long runs are sized (`climbEffortFactor`).
    const racePace = race
      ? (raceTimeS(vdot, RACE_M[race], this.weeklyKm(date)) /
          (RACE_M[race] / 1000)) *
        climbEffortFactor(raceGoal)
      : null;
    const segments =
      runDay === null
        ? [{ intensity: "easy" as const, minutes: options.freeMinutes ?? 30 }]
        : sessionSegments(prefill, template, race, racePace);
    const trueVdot = this.runner.trueVdot();
    const longestBefore = this.runner.longestRecent();
    const done = this.runner.run(segments, {
      afterHeavyLegs: options.afterHeavyLegs,
    });
    const planMetadata = finalisePlanMetadata(
      metadata,
      (prefill.activityType ??
        DEFAULT_CONFIG.activityType) as typeof DEFAULT_CONFIG.activityType
    );
    // The time and distance in the session's work segments, as the run
    // screen records them (`useSessionPlayer.workPortion`): none for a
    // session without work segments, a race among them.
    const workPortion = prefill.segments?.some(isWorkSegment)
      ? { seconds: done.qualityMinutes * 60, meters: done.qualityKm * 1000 }
      : null;
    // The summary's verdict, saved with the run (RunSummary.tsx): a tempo
    // by its work segments (F22), a goal-pace tempo against the pace its
    // blocks pinned.
    const verdict = plannedRunVerdict({
      planMetadata,
      avgPaceSeconds: done.pace,
      workPaceSeconds: workPaceSeconds(workPortion),
      pinnedPaceSeconds: pinnedWorkPace(prefill.segments),
      distance: done.km * 1000,
      runFitness: profile.runFitness,
      unit: "km",
    });
    const doc = runDocument(
      finishedRun(
        done,
        prefill,
        planMetadata,
        verdict,
        workPortion,
        this.habits.ranAll ?? "all"
      ),
      new Date()
    );
    const id = `run-${this.name}-${date}-${String(++this.count)}`;
    const saved = parseSavedRun(id, doc);
    if (!saved) throw new Error(`${id}: the saved run did not read back`);
    this.saved.unshift(saved);
    this.docs.unshift(doc);

    // The server, on the new run (`onRunCreated`): recovery entry, merged
    // into the plan as the trigger writes it.
    let recovery: string | undefined;
    const entry = raceServer.decideRecoveryEntry(profile, state, doc);
    if (entry.write) {
      const { phase, recoveryEndDate, completedRaces } = entry.payload.runPlan;
      state = {
        ...state,
        runPlan: {
          ...state.runPlan!,
          phase,
          recoveryEndDate,
          completedRaces,
        },
      };
      recovery = recoveryEndDate;
      this.events.push(
        `${date}: server entered recovery until ${recoveryEndDate}`
      );
    }

    const claim = runDay?.id
      ? this.claims(state, date).get(runDay.id)
      : undefined;
    const table = prescriptivePaceTableFromFitness(profile.runFitness ?? null);
    const record: RunRecord = {
      date,
      templateId: templateId ?? "free",
      type: template?.type ?? "free",
      done,
      counted: !!claim && claim.claimedSavedRunId === id,
      longestBefore,
      trueVdot,
      prescribedEasy: table ? table.easy : null,
      ownEasy: trainingBands(trueVdot).easy,
      ...(race ? { raceTimeS: done.minutes * 60 } : {}),
      ...(recovery ? { recovery } : {}),
      verdict: verdict?.tone ?? null,
    };
    this.records.push(record);
    if (done.injury)
      this.events.push(
        `${date}: ${done.injury} injury on ${record.templateId}`
      );
    return { state, record };
  }
}
