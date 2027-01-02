import { nameWithOffer } from "@/lib/offeredTrial";
import type { UserProfile } from "@/lib/auth";
import { runModeWithPlan } from "@/features/program/programMaintenance";
import { plannedIntervalPaceSPerKm } from "./intervalRest";
import type {
  ProgramState,
  ScheduledRunDay,
  WorkoutDay,
} from "@/features/program/programTypes";
import type { DayType } from "@/lib/scheduleUtils";
import type { ClaimState } from "@/lib/scheduledRunCompletion";
import {
  resolveTrainingDayForDate,
  runsWrittenForWeek,
  type LiftSlotStatus,
} from "@/lib/trainingResolver";
import {
  liftsOpeningNextWeek,
  planLiftOn,
  type LayoutLift,
  type LayoutRun,
  type WeekLayout,
} from "@/lib/layOutWeek";
import type { RestContext } from "@/features/program/restTime";
import { getActivationFraming } from "@/lib/activationFraming";
import { trainingKind } from "@/lib/trainingKind";
import { isScheduledRaceRunDay, RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { goalDayStart } from "@/lib/raceGoalEntry";
import { resolveRunPlan } from "@/lib/runPlanResolver";
import { lockedPlanRunStarts } from "@/lib/racePlanAccess";
import { START_ON_ARRIVAL_PARAM } from "@/features/run/startOnArrival";
import { runDoseLine } from "@/lib/runDose";
import {
  MIN_RUN_DURATION_SECONDS,
  requiresManualDistance,
  type RunSource,
} from "@/lib/runGuards";
import {
  ADJUST_WEEK_PATH,
  liftsWait,
  PAUSE_CHECK,
  pauseStatusOn,
  runsAreOff,
} from "@/lib/runPause";
import {
  NEAR_RACE_PATH,
  nearRaceNote,
  pausedNearRace,
  raceIsInLine,
} from "@/features/program/nearRace";
import {
  easyRunAdvice,
  planningEasyPaceSPerKm,
  prescriptivePaceTableFromFitness,
  type HeroEasyPace,
} from "@/lib/runPaces";
import { longRunPaceSPerKm } from "@/lib/sizingPace";
import { goesByFeel } from "@/features/program/returnWeek";
import { easyWeekRestLine } from "@/lib/easyWeeksAfterRace";
import { racePaceWorkFor, type RacePaceWork } from "@/lib/racePace";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import { runSessionName } from "@/lib/runSessionAbout";
import { getExerciseById } from "@/lib/exercises";
import { liftDayNameIn } from "@/lib/liftDayLabel";
import { templateOfRunDay } from "@/lib/plannedSessionName";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { liftAsDoneOn } from "@/features/program/carriedLifts";
import { sessionDayContext } from "@/features/program/sessionDay";
import {
  getScheduledRunStatus,
  isNotThisWeek,
  isScheduledRunStartable,
} from "@/lib/scheduledRunStatus";
import {
  resumableWorkout,
  runInProgress,
  storedRunName,
  storedRunTemplate,
  workoutInProgress,
  type RoutinesInFlight,
  type SessionInProgress,
} from "@/lib/sessionsInFlight";
import type { WorkoutDraft } from "@/hooks/useWorkoutDraft";
import type { StoredRunSummary } from "@/lib/runResumeStorage";

/**
 * Today's session on Home: which card shows, and what it says.
 *
 * Home worked this out in its own body, about 180 lines across the page,
 * and read "today" five ways while it did: the shared day key, the
 * training-day resolver's own clock, `localDateString()` for a session
 * explainer no card drew, the moment the page mounted, and the week strip's
 * `new Date()`. After midnight they could disagree, and the rules could only
 * be tested by rendering the page. This takes one day and the data, and
 * decides:
 *
 *  - what kind of day it is: a lifting day when the week laid out
 *    (`layOutWeek`) holds a lift of the plan on it, and a run day when the
 *    plan holds a run on its date;
 *  - on a lifting day, the workout the week lays on it (to do, or done
 *    today), where it opens and its muscle groups;
 *  - on a run day, the planned run, whether it is done, and whether it is a
 *    new person's first. A planned run that waits on Pro, on a half,
 *    marathon or ultra plan past its free week (`runPlanLocked`, Q85), is
 *    still today's: it is named and marked `locked`, and its Start is a
 *    free run's, which every account can record. Home left it out until 23 December 2026, and a runner's plan
 *    vanished from a lifting day with nothing said;
 *  - on a rest day, what the card offers instead: a new lifter's first
 *    workout, a run for someone who runs freely, a new person's first meal,
 *    or tomorrow's session;
 *  - the run already run today, where the card would start a free one
 *    (`DoneRun`): it is the day's session, done, and another is offered
 *    beside it;
 *  - a session under way on this phone (`sessionsInFlight.ts`): on its own
 *    card, in Start's place, when the card is that session, and otherwise
 *    on a strip of its own above the cards;
 *  - the next session in the days ahead, for the week's line under the
 *    hero ("Long run tomorrow");
 *  - what the plan is doing about something that hurts, or an illness
 *    (D2), until the person says it is better.
 *
 * The lifts are the week's (TrainWk1 step 2): today's card, the rest day's
 * "tomorrow" and the week's line name the lift `layOutWeek` lays on the
 * day, the one Home's week strip and day card draw there, so no surface
 * names a lift by its weekday's slot while another names the next in the
 * plan's order. Past Sunday, the lifts the rollover will open next week
 * with are named (`liftsOpeningNextWeek`).
 *
 * How the hero words it (the kicker, the line under its picture) is
 * `homeHero.ts`'s.
 */
export interface TodaySessionInput {
  /** The day, "yyyy-MM-dd". Every rule here reads this one day. */
  today: string;
  profile: UserProfile | null;
  programState: ProgramState | null;
  /** Which planned runs are done (`useClaimMapForProgram`). */
  claimMap: Map<string, ClaimState>;
  /** The saved lift sessions: each one's id and day. */
  workouts: readonly { id: string; date: string }[];
  /** The saved workouts that count toward a first workout
   *  (`isFirstWeekWorkoutEligible`). Absent counts every one in `workouts`. */
  validWorkoutCount?: number;
  /** When the account began, or null until the server has written it. */
  createdAtMs: number | null;
  /** The moment `today` was read: a new account's window ends against it. */
  nowMs: number;
  /** Runs saved over the account's life; null while they are counted. */
  lifetimeRuns: number | null;
  /** Meals logged over the account's life. */
  lifetimeMeals: number;
  /** The week holding `today`, laid out (`layOutWeek`) from the same plan
   *  and sessions: which lift each day holds. Home's strip and day card
   *  read the same one. */
  week: WeekLayout;
  /** The saved runs the week was laid out from: a free run done today is
   *  named by its own distance and time. Absent reads as none. */
  runs?: readonly SavedRunToday[];
  /** A half, marathon or ultra plan past its free first week
   *  (`useRacePlanLocked`): its planned sessions do not start, the race
   *  itself does. Absent reads as not locked. */
  runPlanLocked?: boolean;
  /** The sessions under way on this phone (`useSessionsInFlight`). Absent
   *  reads as none. */
  inFlight?: {
    drafts: readonly WorkoutDraft[];
    run: StoredRunSummary | null;
    /** The saved routines the drafts were kept from, as they are now.
     *  Absent reads as none read: no routine's workout is offered. */
    routines?: RoutinesInFlight;
  };
}

const NO_ROUTINES: RoutinesInFlight = new Map();

/**
 * Where a programme day opens in Train (`?day=N`, or bare `/program` with
 * no day), and where its Start goes: the same day with `start=1`, which
 * Train starts the way its own Start does.
 */
export function liftTargets(index: number | null): {
  dayTarget: string;
  startTarget: string;
} {
  const dayTarget =
    typeof index === "number" ? `/program?day=${index}` : "/program";
  return {
    dayTarget,
    startTarget: typeof index === "number" ? `${dayTarget}&start=1` : dayTarget,
  };
}

/**
 * Where a run's Start goes: straight into the run, the planned one or, with
 * none, a free run, with no second Start on the Run page (`startOnArrival`).
 * The planned one is pinned by its id, and by its template for an older
 * run day without one.
 */
export function runStartTarget(runDay: ScheduledRunDay | null): string {
  const template = runDay
    ? RUN_TEMPLATES.find(
        (item) => item.id === (runDay.userOverride || runDay.templateId)
      )
    : null;
  const params: string[] = [];
  if (template) params.push(`template=${template.id}`);
  if (runDay?.id)
    params.push(`scheduledRunId=${encodeURIComponent(runDay.id)}`);
  params.push(`${START_ON_ARRIVAL_PARAM}=1`);
  return `/run?${params.join("&")}`;
}

export interface TodayLift {
  /** The workout the card offers, or null on a lifting day of the usual
   *  layout when the programme has no workouts at all. */
  workout: WorkoutDay | null;
  /** Its place in the programme, for `?day=N`. */
  index: number | null;
  /** Where the day opens in Train, and where its Start goes
   *  (`liftTargets`). Every Start for it reads these. */
  dayTarget: string;
  startTarget: string;
  /** Its name as Train names it in its week ("Pull B"), or null with no
   *  workout. Absent reads as the day's name without its week. */
  name?: string | null;
  isStartable: boolean;
  /** To do, done, or "none" for a lifting day with no workout. Never
   *  skipped: a skipped lift is not the day's (`layOutWeek`). */
  status: Exclude<LiftSlotStatus, "skipped">;
  /** Its leg lifts are light, with Sunday's long run on today too. */
  isLightForLongRun?: boolean;
  /** Up to three muscle groups, "Chest · Shoulders · Triceps". */
  muscleGroups: string;
  /** The earlier day of this week it was first on, for a lift not done then
   *  and laid on today. Null on its own day, and for one brought forward:
   *  the person chose that. */
  movedFrom?: string | null;
  /** This workout is under way: the card offers Resume in Start's place.
   *  Absent reads as not. */
  inProgress?: SessionInProgress | null;
}

/** What a card reads of a run saved today. */
type SavedRunToday = RunSource & {
  id: string;
  distance?: number;
  duration?: number;
};

/** A free run done today: what the card says of it, and where it opens. */
export interface DoneRun {
  target: string;
  distanceM: number;
  /** Seconds. */
  duration: number;
}

export interface TodayRun {
  /** The planned run, or null on a run day with nothing written yet. */
  runDay: ScheduledRunDay | null;
  /** Where its Start goes (`runStartTarget`). Every Start for it reads
   *  this. A locked run's is a free run's. */
  startTarget: string;
  /** What Start is called on race day (`goalDayStart`). Absent reads as
   *  "Start run". */
  startLabel?: string;
  completed: boolean;
  /** With nothing written, the run done today. Absent reads as none. */
  done?: DoneRun;
  /** The planned run waits on Pro: it is named, with Pro and a free run
   *  offered beside it. Absent reads as not. */
  locked?: boolean;
  /** A new person's first run. */
  isFirst: boolean;
  /** Its dose, as the card states it (`runDoseLine`): "40 min", "15 km",
   *  or "15 km · about 100 min" at a confirmed easy pace. Null with no
   *  planned run. */
  dose: string | null;
  /** A long run that finishes at race pace, which its name says
   *  (Run21 (2), `racePaceWorkFor`). Absent reads as none. */
  racePace?: RacePaceWork | null;
  /** F3: the first hard session back from three weeks off, run by feel
   *  (`firstHardBack`). Absent reads as not. */
  firstHard?: boolean;
  /** Its name as its card names it ("Easy 30", "20 Min Tempo at race pace"),
   *  or null with no planned run. Absent reads as unnamed. */
  name?: string | null;
  /** A run is under way: the card offers Resume in Start's place. Absent
   *  reads as not. */
  inProgress?: SessionInProgress | null;
  /** The easy pace a confirmed benchmark gives (`planningEasyPaceSPerKm`),
   *  s/km, which the hero's line states for an easy or long run, or
   *  "by_feel" (`easyRunAdvice`). Absent reads as none. */
  easyPaceSPerKm?: HeroEasyPace;
  /** The interval pace a confirmed benchmark gives
   *  (`plannedIntervalPaceSPerKm`), s/km: an interval session's rest is a
   *  share of its repeat at it (deep dive D15). Absent reads as none. */
  intervalPaceSPerKm?: number | null;
}

/** Next session, as the rest-day card names it. `dateKey` appears only when
 *  a race plan looks beyond tomorrow. */
export interface TomorrowSession {
  label: string;
  /** Where it opens in Train. */
  target: string;
  dateKey?: string;
}

/** The next session after today, for the week's line on Home ("Long run
 *  tomorrow", "Lower A on Monday"): its name, where it opens, its day, and
 *  how many days ahead it is. */
export interface NextSession {
  label: string;
  /** Where it opens in Train. */
  target: string;
  dateKey: string;
  daysAhead: number;
  /** What the day holds, for a surface that colours it by sport (the Home
   *  Screen widget's tomorrow). Absent reads as unknown. */
  sport?: SessionSport;
}

/** What a day ahead holds: a lift, a run, or both. */
export type SessionSport = "lift" | "run" | "both";

export type RestDayOffer =
  /** A new lifter's first workout: lifts follow the rotation, not the
   *  weekday (ADR-0002), so it is ready any day. */
  | {
      kind: "first-workout";
      workout: WorkoutDay;
      index: number;
      /** As a lifting day's (`liftTargets`). */
      dayTarget: string;
      startTarget: string;
      /** As Train names it in its week. Absent reads as the day's name
       *  without its week. */
      name?: string;
      /** As a lifting day's: up to three muscle groups. Absent reads as
       *  none named. */
      muscleGroups?: string;
      /** Already under way. Absent reads as not. */
      inProgress?: SessionInProgress | null;
    }
  /** Free running plans no days, so a free runner's rest day offers a run. */
  | {
      kind: "free-run";
      /** A free run's Start (`runStartTarget`), or another's after one. */
      startTarget: string;
      /** Today's run, once one is done. Absent reads as none. */
      done?: DoneRun;
      inProgress?: SessionInProgress | null;
    }
  /** A new person with no meal logged yet. */
  | { kind: "first-meal" }
  | {
      kind: "rest";
      tomorrow: TomorrowSession | null;
      /** What the rest is for, in the weeks a race plan keeps easy after a
       *  marathon (`easyWeekRestLine`). */
      reason?: string;
    };

export interface TodaySession {
  type: DayType;
  /** How a lift session's timer will rest, so its card's minutes price
   *  it: the person's fixed rest, and the length the plan is built for. */
  restContext: RestContext;
  /** Set on a lifting day ("lift" or "both"). */
  lift: TodayLift | null;
  /** Set on a run day ("run" or "both"). */
  run: TodayRun | null;
  /** Set on a rest day. */
  rest: RestDayOffer | null;
  /** On a day with both, the run is drawn above the lift: the person's
   *  aim is their running ("Support my running"), as setup's review
   *  already shows. Absent reads as the lift first. */
  runFirst?: boolean;
  /** Sessions under way that are not today's card: each gets a strip of
   *  its own above the cards. Absent reads as none. */
  inProgressElsewhere?: SessionInProgress[];
  /** The next session in the six days after today, whatever today is.
   *  Absent reads as none. */
  next?: NextSession | null;
  /** D2: the plan is easing the runs, or has taken them off, until the
   *  person says it is better. Absent reads as not. */
  pause?: TodayPause | null;
}

/** What Home's card says about eased or absent runs, and where the weekly
 *  question is answered. */
export interface TodayPause {
  title: string;
  body: string;
  /** The runs are off altogether. */
  off: boolean;
  /** Where it is answered, and what the way there is called. */
  target: string;
  action: string;
  /** The race is this week, and what to do about it comes first. */
  race?: true;
}

/** The plan's pause as Home says it (`pauseStatusOn`), or null with no plan
 *  of runs to pause. */
function todayPause(
  profile: UserProfile | null,
  programState: ProgramState | null,
  today: string
): TodayPause | null {
  const pause = programState?.runPlan?.pause;
  // D3: an illness or runs taken off in race week: the race is what to
  // decide on, and it still is for the days after (`pausedNearRace`).
  const race = pausedNearRace(profile, programState, today);
  if (race)
    return {
      title: raceIsInLine(race.daysToRace).replace(/\.$/, ""),
      body: nearRaceNote(race),
      off: runsAreOff(pause),
      target: NEAR_RACE_PATH,
      action: "Decide about the race",
      race: true,
    };
  if (!pause || runModeWithPlan(profile, programState) === "freeform")
    return null;
  return {
    ...pauseStatusOn(pause, today),
    off: runsAreOff(pause),
    target: ADJUST_WEEK_PATH,
    action: PAUSE_CHECK.question,
  };
}

export function todaySession(input: TodaySessionInput): TodaySession {
  const { today, profile, programState, claimMap, workouts } = input;
  // The resolver is asked with today's week key, as it asks of every caller,
  // so a legacy run day cannot borrow this week's status for next week.
  const currentWeekKey = localWeekKey(parseLocalDate(today));
  const resolved = resolveTrainingDayForDate({
    dateKey: today,
    profile,
    programState,
    currentWeekKey,
    claimMap,
    todayKey: today,
  });
  const day = input.week.days.find((d) => d.date === today) ?? null;
  // The lift the week lays on today: the one to do (the cursor's next, the
  // one Train starts), or one done today. A lift whose day passed sits on a
  // later lift day, and once the week's lifts are done or rested the day
  // holds none.
  // D2: with an illness the lifts wait, and only one done today is on the day.
  const waits = liftsWait(programState?.runPlan?.pause);
  const laidToday = day ? planLiftOn(day) : null;
  const liftToday = waits && laidToday?.state !== "done" ? null : laidToday;
  // A lifting day of the usual layout with no workout in the plan at all
  // still says so ("Check your lifting plan").
  const noWorkouts =
    !liftToday &&
    !waits &&
    !programState?.workouts?.length &&
    !!day?.liftDay &&
    !day.beforeStart &&
    !day.raceRest;
  const lifting = !!liftToday || noWorkouts;
  // A run is today's when the plan holds one on today's date, whatever the
  // weekday (ADR-0002): a Sunday race, or a run moved to a lifting day.
  // Before the week's runs are written (free running), the usual layout's
  // run days are run days.
  const pattern = resolved.scheduleType;
  // A planned session on a locked plan is still the day's, marked so its
  // card offers Pro and a free run; one already done or skipped says so as
  // before.
  const plannedRun = resolved.run.runDay;
  const lockedRun =
    input.runPlanLocked === true &&
    plannedRun !== null &&
    planRunLocked(plannedRun) &&
    !resolved.run.isCompleted &&
    isScheduledRunStartable(getScheduledRunStatus(plannedRun));
  // One taken out of a crowded week is not the day's either (D1): the card
  // is the lift, or the rest day with the next session on it.
  const notToday =
    plannedRun !== null &&
    isNotThisWeek(plannedRun) &&
    !resolved.run.isCompleted;
  const running =
    (plannedRun !== null && !notToday) ||
    (!runsWrittenForWeek(programState, currentWeekKey, currentWeekKey) &&
      (pattern === "run" || pattern === "both"));
  const type: DayType =
    lifting && running ? "both" : lifting ? "lift" : running ? "run" : "rest";

  const framingInput = {
    createdAtMs: input.createdAtMs,
    nowMs: input.nowMs,
    todayType: type,
    workoutCount: input.validWorkoutCount ?? workouts.length,
    // While the runs are counted, read as having some, so the run card
    // never flashes "Your first run" before the count lands.
    runCount: input.lifetimeRuns ?? 1,
    mealCount: input.lifetimeMeals,
  };
  const framing = getActivationFraming(framingInput);
  // A run day with nothing written holds a free run, done once one is saved.
  const freeRunDone =
    running && plannedRun === null ? doneRunToday(input) : null;

  return placeInProgress(input, {
    type,
    restContext: plannedRestContext(profile, programState),
    lift: liftToday
      ? todayLift(programState, liftToday, today, profile)
      : noWorkouts
        ? {
            workout: null,
            index: null,
            ...liftTargets(null),
            name: null,
            isStartable: false,
            status: "none",
            muscleGroups: "",
          }
        : null,
    run: running
      ? {
          runDay: resolved.run.runDay,
          startTarget: runStartTarget(lockedRun ? null : resolved.run.runDay),
          ...(plannedRun &&
            isScheduledRaceRunDay(plannedRun) && {
              startLabel: goalDayStart(
                resolveRunPlan(profile, programState, today).raceGoal
              ),
            }),
          completed: resolved.run.isCompleted || freeRunDone !== null,
          ...(freeRunDone && { done: freeRunDone }),
          ...(lockedRun && { locked: true }),
          isFirst: framing.firstRun && !lockedRun && !freeRunDone,
          dose: runDose(resolved.run.runDay, profile, programState),
          easyPaceSPerKm:
            easyRunAdvice(
              prescriptivePaceTableFromFitness(profile?.runFitness)
            ) === "by_feel"
              ? "by_feel"
              : planningEasyPaceSPerKm(profile?.runFitness),
          intervalPaceSPerKm: plannedIntervalPaceSPerKm(profile?.runFitness),
          ...runNameAndPace(resolved.run.runDay, profile, programState),
          ...(isFirstHard(resolved.run.runDay, profile, programState) && {
            firstHard: true,
          }),
        }
      : null,
    rest:
      type === "rest"
        ? restDayOffer(input, {
            // A new person's first workout is ready any day, so a rest day
            // asks the lifting day's question.
            firstWorkout:
              !waits &&
              getActivationFraming({
                ...framingInput,
                todayType: "lift",
              }).firstWorkout,
            firstMeal: !waits && framing.firstMeal,
          })
        : null,
    ...(profile?.primaryGoal === "running" && { runFirst: true }),
    next: nextSessionAhead(input, NEXT_SESSION_DAYS),
    pause: todayPause(profile, programState, today),
  });
}

/**
 * The run done today outside the plan, or null: the one the week lays on
 * today as done, which its strip fills and Train's day card opens. The
 * newest of several, as Train's card leads with. A run that counts in no
 * total, saved over a warning or a few seconds long, leaves the card's
 * Start in place.
 */
function doneRunToday(input: TodaySessionInput): DoneRun | null {
  const day = input.week.days.find((d) => d.date === input.today);
  for (const session of day?.sessions ?? []) {
    if (session.sport !== "run" || session.plan || session.state !== "done")
      continue;
    const run = input.runs?.find((r) => r.id === session.savedRunId);
    if (run && (session.counts || isUntypedDistance(run)))
      return {
        target: `/run/${run.id}`,
        distanceM: run.distance ?? 0,
        duration: run.duration ?? 0,
      };
  }
  return null;
}

/** A run on a treadmill, or tracked without GPS, whose distance was never
 *  typed in. It adds no kilometres, and it was run all the same. */
function isUntypedDistance(run: SavedRunToday): boolean {
  return (
    requiresManualDistance(run) &&
    !run.distance &&
    (run.duration ?? 0) >= MIN_RUN_DURATION_SECONDS
  );
}

/** Today's card for the lift the week lays on today. */
function todayLift(
  programState: ProgramState | null,
  lift: LayoutLift,
  today: string,
  profile: UserProfile | null
): TodayLift {
  const done = lift.state === "done";
  // Its leg lifts at the weights Train opens it with beside Sunday's long
  // run.
  const workout =
    lift.workout &&
    liftAsDoneOn(lift.workout, programState, today, profile?.weekSchedule);
  return {
    workout,
    ...(workout !== lift.workout && { isLightForLongRun: true }),
    index: lift.index,
    ...liftTargets(lift.index),
    name: lift.workout
      ? weekDayName(programState, lift.index, lift.workout)
      : null,
    isStartable: !done,
    status: done ? "completed" : "planned",
    muscleGroups: muscleGroupsOf(lift.workout),
    movedFrom:
      !done && lift.movedFrom && lift.date && lift.movedFrom < lift.date
        ? lift.movedFrom
        : null,
  };
}

/** How far ahead the week's line looks for the next session: six days, so
 *  a weekday it names ("on Monday") is never today's own. */
const NEXT_SESSION_DAYS = 6;

/** The first day after today, within `maxDaysAhead`, that holds a session,
 *  named as the rest day's card names tomorrow's (`sessionsAhead`). */
function nextSessionAhead(
  input: TodaySessionInput,
  maxDaysAhead: number
): NextSession | null {
  const ahead = sessionsAhead(input);
  for (let daysAhead = 1; daysAhead <= maxDaysAhead; daysAhead += 1) {
    const session = ahead(daysAhead);
    if (session)
      return {
        label: session.label,
        target: session.target,
        dateKey: localDateString(
          addLocalDays(parseLocalDate(input.today), daysAhead)
        ),
        daysAhead,
        sport: session.sport,
      };
  }
  return null;
}

/**
 * Put each session under way on the card it belongs to, or on a strip of
 * its own. A workout belongs to today's lift card, or a new lifter's first
 * workout, when the card is that programme day; a saved routine's has no
 * card, so it always has a strip. A run belongs to today's run card while
 * that card could still start one, or to a free runner's run card while it
 * has no run done to show; a run can be under way only one at a time, so
 * the one in flight is the one Start would have begun.
 */
function placeInProgress(
  input: TodaySessionInput,
  session: TodaySession
): TodaySession {
  const { profile, programState, inFlight } = input;
  if (!inFlight) return { ...session, inProgressElsewhere: [] };
  const elsewhere: SessionInProgress[] = [];
  let { lift, run, rest } = session;

  const workout = resumableWorkout(
    inFlight.drafts,
    programState,
    sessionDayContext(programState, profile),
    inFlight.routines ?? NO_ROUTINES
  );
  if (workout) {
    const strip = workoutInProgress(workout, (dayIndex) => {
      const day = programState?.workouts?.[dayIndex];
      return day ? weekDayName(programState, dayIndex, day) : "Workout";
    });
    const dayIndex = workout.kind === "programme" ? workout.dayIndex : null;
    if (dayIndex !== null && lift?.workout && lift.index === dayIndex)
      lift = { ...lift, inProgress: strip };
    else if (
      dayIndex !== null &&
      rest?.kind === "first-workout" &&
      rest.index === dayIndex
    )
      rest = { ...rest, inProgress: strip };
    else elsewhere.push(strip);
  }

  if (inFlight.run) {
    const template = storedRunTemplate(inFlight.run.config);
    const strip = runInProgress(
      inFlight.run,
      storedRunName(
        inFlight.run.config,
        racePaceWorkFor(template, profile, programState?.runPlan),
        resolveDistanceUnit(profile?.preferredDistanceUnit)
      )
    );
    const runCardStarts =
      run !== null &&
      !run.completed &&
      (run.runDay === null ||
        isScheduledRunStartable(getScheduledRunStatus(run.runDay)));
    if (runCardStarts && run) run = { ...run, inProgress: strip };
    else if (rest?.kind === "free-run" && !rest.done)
      rest = { ...rest, inProgress: strip };
    else elsewhere.push(strip);
  }

  return { ...session, lift, run, rest, inProgressElsewhere: elsewhere };
}

function restDayOffer(
  input: TodaySessionInput,
  day: {
    firstWorkout: boolean;
    firstMeal: boolean;
  }
): RestDayOffer {
  const { profile, programState } = input;
  // The first workout still leads for someone who also lifts; after it, a
  // free runner's day offers a run. Free running has no planned days, so
  // "Rest day" was wrong for anyone who runs freely, a lifter included.
  // Whether they run is the plan's to say (`trainingKind`, App1 Q23), so a
  // lifter who took up running is offered one too.
  if (day.firstWorkout) {
    // The week's next lift: the cursor's, laid on a later day.
    const index = input.week.next?.index ?? -1;
    const workout = index >= 0 ? programState?.workouts?.[index] : undefined;
    if (workout)
      return {
        kind: "first-workout",
        workout,
        index,
        ...liftTargets(index),
        name: weekDayName(programState, index, workout),
        muscleGroups: muscleGroupsOf(workout),
      };
  }
  // A plan with no race date is a plan here, though the profile says free
  // running (Run24 (3)).
  const runMode = runModeWithPlan(profile, programState);
  // Free running is the profile's own word (a missing run mode is not it),
  // and a plan with no race date is not free running.
  if (
    profile?.runMode === "freeform" &&
    runMode === "freeform" &&
    trainingKind(profile, programState).runs
  ) {
    const done = doneRunToday(input);
    return {
      kind: "free-run",
      startTarget: runStartTarget(null),
      ...(done && { done }),
    };
  }
  // A race plan's rest day must stay rest, and so must the starter goal's
  // (Run9) and a plan with no race date's. It cannot lead with a food
  // prompt or offer an unscheduled run to satisfy activation.
  const raceRest =
    runMode === "race_prep" || runMode === "starter" || runMode === "rolling";
  if (day.firstMeal && !raceRest) return { kind: "first-meal" };
  const reason =
    runMode === "race_prep"
      ? easyWeekRestLine(programState?.runPlan, input.today)
      : null;
  return {
    kind: "rest",
    tomorrow: nextRestSession(input, raceRest ? 7 : 1),
    ...(reason ? { reason } : {}),
  };
}

/** A rest day's card names tomorrow's session. A race plan's rest day can
 *  name the next planned session through the coming week without starting
 *  it. */
function nextRestSession(
  input: TodaySessionInput,
  maxDaysAhead: number
): TomorrowSession | null {
  const ahead = sessionsAhead(input);
  for (let daysAhead = 1; daysAhead <= maxDaysAhead; daysAhead += 1) {
    const session = ahead(daysAhead);
    if (session) {
      const { label, target, dateKey } = session;
      return dateKey ? { label, target, dateKey } : { label, target };
    }
  }
  return null;
}

/**
 * The session a day ahead holds, named as the rest day's card names it,
 * by how many days after today it is.
 *
 * In this week, the week laid out says: the lift laid on the day and the
 * run the plan holds on its date, each still to do. A lift whose day
 * passed sits on the next free lift day, and a day whose lift went to an
 * earlier one names none; a run skipped names none.
 *
 * Past Sunday, the plan holds next week's lifts in no day yet, so the
 * rollover's opening is named (`liftsOpeningNextWeek`), and a run the plan
 * holds on the date; resolved with TODAY's week key, so a legacy run day
 * cannot borrow this week's status for next week. Before next week's runs
 * are written, a run day of the usual layout is named by its type, unless
 * the person runs freely: free running plans no day.
 */
function sessionsAhead(
  input: TodaySessionInput
): (daysAhead: number) => (TomorrowSession & { sport: SessionSport }) | null {
  const { today, profile, programState, claimMap, week } = input;
  const currentWeekKey = localWeekKey(parseLocalDate(today));
  const nextWeek = new Map(
    liftsOpeningNextWeek(week, profile, programState).map((l) => [
      l.date,
      l.lift,
    ])
  );
  const waits = liftsWait(programState?.runPlan?.pause);
  const unit = resolveDistanceUnit(profile?.preferredDistanceUnit);
  const runName = (runDay: ScheduledRunDay) => {
    const template = templateOfRunDay(runDay);
    return nameWithOffer(
      runSessionName(
        template,
        racePaceWorkFor(template, profile, programState?.runPlan),
        unit
      ),
      runDay
    );
  };
  return (daysAhead) => {
    const date = addLocalDays(parseLocalDate(today), daysAhead);
    const dateKey = localDateString(date);
    const day = week.days.find((d) => d.date === dateKey);
    let lift: LayoutLift | null;
    let run: string | null;
    if (day) {
      lift =
        day.sessions.find(
          (s): s is LayoutLift =>
            s.sport === "lift" && s.plan && s.state === "planned"
        ) ?? null;
      const planned = day.sessions.find(
        (s): s is LayoutRun =>
          s.sport === "run" && s.plan && s.state === "planned"
      );
      run = planned?.runDay ? runName(planned.runDay) : null;
    } else {
      lift = nextWeek.get(dateKey) ?? null;
      const next = resolveTrainingDayForDate({
        dateKey,
        profile,
        programState,
        currentWeekKey,
        claimMap,
        todayKey: today,
      });
      const written = runsWrittenForWeek(
        programState,
        localWeekKey(date),
        currentWeekKey
      );
      run = next.run.runDay
        ? runName(next.run.runDay)
        : !written &&
            !week.freeRunning &&
            (next.scheduleType === "run" || next.scheduleType === "both")
          ? "Run"
          : null;
    }
    // D2: with an illness none is named, whatever the week is laid out as.
    if (waits) lift = null;
    // Named as Train names it in its week: "Pull B".
    const liftName =
      lift?.workout && lift.index !== null
        ? weekDayName(programState, lift.index, lift.workout)
        : null;
    const label =
      liftName && run ? `${liftName} and ${run}` : (liftName ?? run);
    if (!label) return null;
    const target =
      liftName && lift?.index !== null && lift?.index !== undefined
        ? `/program?day=${lift.index}`
        : `/program?tab=run&rday=${dateKey}`;
    const sport: SessionSport =
      liftName && run ? "both" : liftName ? "lift" : "run";
    return daysAhead === 1
      ? { label, target, sport }
      : { label, target, dateKey, sport };
  };
}

/** A planned run's dose at the pace its plan sizes it at (Run21 (5), C1),
 *  in the person's unit, as its name is. */
function runDose(
  runDay: ScheduledRunDay | null,
  profile: UserProfile | null,
  programState: ProgramState | null
): string | null {
  const template = runDay
    ? RUN_TEMPLATES.find(
        (t) => t.id === (runDay.userOverride || runDay.templateId)
      )
    : null;
  return template
    ? runDoseLine(
        template,
        longRunPaceSPerKm(profile, programState?.runPlan),
        plannedIntervalPaceSPerKm(profile?.runFitness),
        resolveDistanceUnit(profile?.preferredDistanceUnit)
      )
    : null;
}

/** A programme day's name as Train shows it in its week ("Pull B"). */
function weekDayName(
  programState: ProgramState | null,
  index: number | null,
  workout: WorkoutDay
): string {
  return liftDayNameIn(
    (programState?.workouts ?? []).map((w) => w.dayName),
    index ?? -1,
    workout.dayName
  );
}

/** How a session's timer will rest, which its minutes are priced with. */
export function plannedRestContext(
  profile: UserProfile | null,
  programState: ProgramState | null
): RestContext {
  return {
    fixedRest: profile?.defaultRestSeconds,
    sessionMinutes: programState?.sessionMinutes,
    ...(programState?.settings?.loadUnit
      ? { loadUnit: programState.settings.loadUnit }
      : {}),
  };
}

/** Up to three of a workout's muscle groups, then "+ more". */
export function muscleGroupsOf(workout: WorkoutDay | null): string {
  if (!workout) return "";
  const groups = workout.exercises
    .map((ex) => getExerciseById(ex.exerciseId ?? "")?.category)
    .filter(Boolean);
  const unique = [...new Set(groups)] as string[];
  if (unique.length === 0) return "";
  if (unique.length <= 3) return unique.join(" · ");
  return unique.slice(0, 3).join(" · ") + " + more";
}

/** F3: whether today's run is the first hard one back, run by feel. A tempo
 *  at the race's own pace keeps its pace, as on the run screen. */
function isFirstHard(
  runDay: ScheduledRunDay | null,
  profile: Parameters<typeof runNameAndPace>[1],
  programState: Parameters<typeof runNameAndPace>[2]
): boolean {
  return goesByFeel(
    programState,
    runDay,
    runNameAndPace(runDay, profile, programState).racePace
  );
}

/** A planned run's race-pace work, and its name as its card names it. */
function runNameAndPace(
  runDay: ScheduledRunDay | null,
  profile: UserProfile | null,
  programState: TodaySessionInput["programState"]
): Pick<TodayRun, "name" | "racePace"> {
  const template = templateOfRunDay(runDay);
  const racePace = racePaceWorkFor(template, profile, programState?.runPlan);
  return {
    racePace,
    name: template
      ? nameWithOffer(
          runSessionName(
            template,
            racePace,
            resolveDistanceUnit(profile?.preferredDistanceUnit)
          ),
          runDay
        )
      : null,
  };
}

/** Whether a planned run waits on Pro when its plan is locked: every
 *  planned session but the race itself (`lockedPlanRunStarts`). */
function planRunLocked(runDay: ScheduledRunDay | null): boolean {
  const template = templateOfRunDay(runDay);
  return !!template && !lockedPlanRunStarts(template.type);
}
