/**
 * A race with no week left to build in, for someone back from a break (D3).
 *
 * The fell-behind sheet offered "Realign my plan" to a runner two or three
 * weeks away from running with their race days off, and the realign changed
 * nothing: every week left is taper. The useful question there is about the
 * race. So the sheet says how far off it is and offers three ways: run it
 * easy, move it, or skip it, once it has asked whether they have been ill. In
 * race week it asks as soon as someone says they are ill or their runs are
 * off, and says not to race while they are, and as soon as they say it hurts
 * or they have a cold. Someone running easily through something that hurts
 * for a week or more, or back from it with their longest run well short of
 * what they had built, is asked as soon as no build week is left: easy weeks
 * have runs in them, so no break of two weeks ever asked.
 *
 * WHERE THE RULES COME FROM. Rest while an illness reaches the whole body,
 * then back a step at a time, is the consensus D2 reads (`runPause.ts`). The
 * seven days without a fever or chest symptoms (`SYMPTOM_FREE_DAYS`) are a
 * judgement, not a figure from it. Fourteen days off is the line the welcome
 * back already keeps (`WELCOME_BACK_DAYS`). No build week left is the race
 * check's own count (`raceLongRunCheck`): the weeks to the race less its
 * taper.
 *
 * Pure and light: Home reads it on every visit, so it loads no scheduler.
 */
import type { UserProfile } from "@/lib/auth";
import {
  localWeekKey,
  parseLocalDate,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import { easyRaceChosen } from "@/lib/easyRace";
import { resolveRunPlan } from "@/lib/runPlanResolver";
import { pausedFrom, runsAreOff, type RunPause } from "@/lib/runPause";
import { runSessionDays, type DatedRun } from "./layoffDetection";
import { WELCOME_BACK_DAYS } from "./liftLayoff";
import type { ProgramState } from "./programTypes";
import { TAPER_WEEKS_BY_DISTANCE } from "./runPlanTiming";

/** Days without a fever or chest symptoms before the race is offered at
 *  all. A judgement (module header). */
export const SYMPTOM_FREE_DAYS = 7;

/** How long after the first run back the race is still asked about. Monday's
 *  sheet is the next chance for someone who ran once at the weekend. A
 *  Tropos heuristic. */
const JUST_BACK_DAYS = 7;

export interface NearRace {
  /** 0 on race day. */
  daysToRace: number;
  /** Days between runs: since the last one, or in the break just ended. */
  daysOff: number;
  /** They have not run since. */
  stillAway: boolean;
  /** What the person has already said on Adjust this week (D2): that they
   *  are ill, or that something stops them running. */
  said: "ill" | "hurts" | "sore" | "cold" | null;
  /** Their longest run of the last month is well short of what they had
   *  built before it hurt, or they were ill. */
  isShort?: true;
}

/** A longest run under this share of the block's is well short of it. A
 *  Tropos heuristic. */
const WELL_SHORT = 0.6;
const LAST_MONTH_DAYS = 30;

type RaceProfile = Pick<UserProfile, "runMode" | "raceGoal">;

const daysBetween = (from: string, to: string): number =>
  Math.round(
    (parseLocalDate(to).getTime() - parseLocalDate(from).getTime()) / 86_400_000
  );

/** The weeks from this one to the race, less its taper, or null for a race
 *  whose taper isn't known: 0 or less leaves no week to build in. */
export function buildWeeksLeft(
  goal: { distance: string; targetDate: string },
  today: string
): number | null {
  const taperWeeks: number | undefined = (
    TAPER_WEEKS_BY_DISTANCE as Record<string, number>
  )[goal.distance];
  if (taperWeeks === undefined) return null;
  const weeksToRace = wholeWeeksBetween(
    localWeekKey(parseLocalDate(today)),
    localWeekKey(parseLocalDate(goal.targetDate))
  );
  return weeksToRace - taperWeeks;
}

/** A race still ahead with no week left before its taper. */
function raceHasNoBuildLeft(
  profile: RaceProfile | null | undefined,
  programState: ProgramState | null | undefined,
  /** Local "YYYY-MM-DD". */
  today: string
): boolean {
  const goal = profile?.raceGoal;
  if (profile?.runMode !== "race_prep" || !goal) return false;
  const plan = resolveRunPlan(profile, programState, today);
  if (plan.isElapsed || plan.inRecovery) return false;
  const left = buildWeeksLeft(goal, today);
  return left !== null && left <= 0;
}

/** The same, not already set to be run easy. */
export const raceIsNear = (
  profile: RaceProfile | null | undefined,
  programState: ProgramState | null | undefined,
  /** Local "YYYY-MM-DD". */
  today: string
): boolean =>
  raceHasNoBuildLeft(profile, programState, today) &&
  !easyRaceChosen(programState, profile?.raceGoal?.targetDate);

/** From this many days before the race, someone ill, or whose runs are off,
 *  is asked about it at once: a fever said on the Wednesday of race week was
 *  followed by a race on the Sunday, and nothing said not to run it. The
 *  same seven days as `SYMPTOM_FREE_DAYS`. */
const RACE_WEEK_DAYS = SYMPTOM_FREE_DAYS;

/**
 * The race to ask about for someone who has said they are ill, or that their
 * runs are off, in the last week before it, or was until this week. However
 * short the spell, and with no runs read: they have said it. "Run it easy",
 * chosen before, does not answer for an illness since.
 */
export function pausedNearRace(
  profile: RaceProfile | null | undefined,
  programState: ProgramState | null | undefined,
  /** Local "YYYY-MM-DD". */
  today: string
): NearRace | null {
  if (!raceHasNoBuildLeft(profile, programState, today)) return null;
  const daysToRace = daysBetween(today, profile!.raceGoal!.targetDate);
  if (daysToRace > RACE_WEEK_DAYS) return null;
  const pause = programState?.runPlan?.pause;
  if (runsAreOff(pause) || pause?.kind === "ladder")
    return {
      daysToRace,
      daysOff: daysBetween(pausedFrom(pause!), today),
      stillAway: true,
      said: pause!.kind === "ill" ? "ill" : "hurts",
    };
  if (!raceIsNear(profile, programState, today)) return null;
  if (pause) return easedNearRace(pause, daysToRace);
  const spell = programState?.runsOff?.at(-1);
  return spell && daysBetween(spell.until, today) < SYMPTOM_FREE_DAYS
    ? {
        daysToRace,
        daysOff: daysBetween(spell.from, spell.until),
        stillAway: false,
        said: null,
      }
    : null;
}

/** The race to ask about for someone whose runs are eased. */
const easedNearRace = (pause: RunPause, daysToRace: number): NearRace | null =>
  pause.kind === "sore" || pause.kind === "cold"
    ? { daysToRace, daysOff: 0, stillAway: false, said: pause.kind }
    : null;

/** Whether the runs of the last month are well short of the longest the
 *  block had held, on the way back from a pause. */
function isWellShort(
  programState: ProgramState | null | undefined,
  recentRuns: readonly DatedRun[],
  today: string
): boolean {
  const plan = programState?.runPlan;
  if (!plan?.comingBack?.pausedFrom) return false;
  const { heldLongKm, heldLongMinutes } = plan.blockInputs ?? {};
  const month = recentRuns.filter(
    (run) => run.date && daysBetween(run.date, today) <= LAST_MONTH_DAYS
  );
  const longest = (of: (run: DatedRun) => number) =>
    Math.max(0, ...month.map(of));
  if (heldLongKm)
    return (
      longest((run) => (run.distance ?? 0) / 1000) < WELL_SHORT * heldLongKm
    );
  return (
    !!heldLongMinutes &&
    longest((run) => (run.duration ?? 0) / 60) < WELL_SHORT * heldLongMinutes
  );
}

/**
 * The race to ask about, for someone who has had two weeks or more without a
 * run, or whose break of that length ended in the last week, or who has said
 * why in race week (`pausedNearRace`), or for whom it has hurt a week or is
 * well short of what they had built (`isWellShort`); null otherwise, and until their runs
 * are read: a break is never guessed at.
 */
export function nearRaceAfterBreak(input: {
  profile: RaceProfile | null | undefined;
  programState: ProgramState | null | undefined;
  recentRuns: readonly DatedRun[] | null | undefined;
  today: string;
}): NearRace | null {
  const { profile, programState, recentRuns, today } = input;
  const said = pausedNearRace(profile, programState, today);
  if (said) return said;
  if (!recentRuns || !raceIsNear(profile, programState, today)) return null;
  const pause = programState?.runPlan?.pause;
  const daysToRace = Math.max(
    0,
    daysBetween(today, profile!.raceGoal!.targetDate)
  );
  if (
    pause?.kind === "sore" &&
    daysBetween(pausedFrom(pause), today) >= JUST_BACK_DAYS
  )
    return easedNearRace(pause, daysToRace);
  if (!pause && isWellShort(programState, recentRuns, today))
    return {
      daysToRace,
      daysOff: 0,
      stillAway: false,
      said: null,
      isShort: true,
    };
  const days = [...new Set(runSessionDays(recentRuns))]
    .filter((day) => day <= today)
    .sort();
  const last = days.at(-1);
  if (!last) return null;

  let daysOff = daysBetween(last, today);
  const stillAway = daysOff >= WELCOME_BACK_DAYS;
  if (!stillAway) {
    // The break before the first run back, when that run is days old.
    daysOff = 0;
    for (let i = days.length - 1; i > 0; i--) {
      if (daysBetween(days[i], today) >= JUST_BACK_DAYS) break;
      const gap = daysBetween(days[i - 1], days[i]);
      if (gap >= WELCOME_BACK_DAYS) {
        daysOff = gap;
        break;
      }
    }
    if (daysOff === 0) return null;
  }

  return {
    daysToRace,
    daysOff,
    stillAway,
    said:
      pause?.kind === "ill"
        ? "ill"
        : runsAreOff(pause) || pause?.kind === "ladder"
          ? "hurts"
          : null,
  };
}

/** What the notice about it says, on Train and Home. */
export function nearRaceNote({ said, daysOff, isShort }: NearRace): string {
  if (said === "sore")
    return "You’ve said it hurts to run. Decide how to take the race.";
  if (said === "cold")
    return "You’ve said you have a cold. Decide how to take the race.";
  if (isShort)
    return "Your longest run lately is well short of what you’d built. Decide how to take the race.";
  if (said === "ill")
    return "Don’t race while you’re ill. You can move it or skip it.";
  if (said === "hurts")
    return "Your runs aren’t back yet. You can move it or skip it.";
  return daysOff < WELCOME_BACK_DAYS
    ? "You’ve just had time off your runs. Decide how to take it."
    : `You’ve had ${daysOff} days without a run, and there’s no time left to build up.`;
}

/** Opens what to do about the race, on Train's Run tab. */
export const NEAR_RACE_PARAM = "race-near";
export const NEAR_RACE_PATH = `/program?tab=run&${NEAR_RACE_PARAM}=1`;

/** "Your race is in 12 days." */
export function raceIsInLine(daysToRace: number): string {
  if (daysToRace <= 0) return "Your race is today.";
  if (daysToRace === 1) return "Your race is tomorrow.";
  return `Your race is in ${daysToRace} days.`;
}
