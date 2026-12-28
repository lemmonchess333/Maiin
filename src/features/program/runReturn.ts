/**
 * A runner's welcome back: whether Home greets someone coming back to
 * running, and what it offers them.
 *
 * The lifter's twin is `liftLayoff.ts`, and this keeps its two lines rather
 * than drawing new ones. Both are imported, not copied:
 *
 *   - From two weeks away (`WELCOME_BACK_DAYS`), a free runner is offered an
 *     easy run. Nothing about their running is planned, so nothing changes;
 *     the greeting and one easy first run are the whole of it.
 *   - From three weeks away (`LAYOFF_DETRAINED_DAYS`), a race plan opens the
 *     fell-behind sheet in its welcome-back register. That sheet says the
 *     plan will ease the runner back in, and a rebuild does so only from
 *     that line, where the generator plans re-entry weeks. Between the two
 *     lines a race plan's gap is a scheduling miss, which the weekly check's
 *     realign already answers.
 *
 * One race is asked about from two weeks (D3, `nearRace.ts`): a race with no
 * week left to build in, where the fell-behind sheet asks whether to run it
 * easy, move it or skip it. Someone whose runs are off because they said it
 * hurts to run, or that they are ill (D2), is asked about that race and
 * greeted for nothing else: they have not come back.
 *
 * Only someone whose plan has running in it is greeted (`runningPlan`, from
 * `trainingKind`), and only once they have a run to be back from: a new
 * account has none, and a lift-only plan has nothing to return to.
 *
 * The absence is the running half of the one return check
 * (`trainingReturn.ts`, App1 Q35): saved runs through the shared eligibility
 * rule, measured by the rule the race plan's re-entry measures with
 * (`absenceFromDays`), so the sheet's words and the plan a rebuild makes
 * agree, and the lifter's return is measured the same way.
 *
 * This module REPORTS. Home shows the surface and the sheets act; no plan
 * changes here.
 */
import type { UserProfile } from "@/lib/auth";
import { easyRaceChosen } from "@/lib/easyRace";
import { resolveRunPlan } from "@/lib/runPlanResolver";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { runsAreOff } from "@/lib/runPause";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { trainingKind, type TrainingKindProfile } from "@/lib/trainingKind";
import type { ProgramState, ScheduledRunDay } from "./programTypes";
import { WELCOME_BACK_DAYS } from "./liftLayoff";
import { raceIsNear } from "./nearRace";
import { classifyLayoff, type SportAbsence } from "./layoffDetection";

/**
 * What the person's running is, as far as a welcome back cares.
 *
 *   - `none`: nothing to greet: no running in the plan (a lift-only
 *     programme), its runs are off (D2), or the race ahead is to be run
 *     easy (`easyRace.ts`).
 *   - `free`: running with no race ahead: free running, or a race plan
 *     whose race has passed or is in its recovery weeks.
 *   - `race`: a race still ahead, which the plan builds toward and a
 *     rebuild can re-plan from today.
 *   - `race-near`: a race ahead with no week left before its taper, not yet
 *     set to be run easy (`raceIsNear`).
 */
export type RunningPlan = "none" | "free" | "race" | "race-near";

/** What the welcome back offers: an easy run, or the race plan's sheet (its
 *  rebuild, or what to do about a near race). */
export type RunReturnOffer = "easy-run" | "rebuild";

export interface RunReturnAssessment {
  /** Whole days since the last run that counts; null with no such run, or
   *  while the runs are not yet known. */
  daysAway: number | null;
  /** The latest eligible session, only when the history reader knows it. */
  lastRunTemplateId?: string;
  /**
   * Dismissal identity for this absence: the day of the last run that
   * counts. A later absence has a later last run, so it asks again; a key
   * based on today would ask again tomorrow.
   */
  dismissKey: string | null;
  /** What Home offers, or null when it greets no one. */
  offer: RunReturnOffer | null;
}

/** The easy run the free runner's welcome back starts: Easy 20, the short
 *  easy run in the library, at conversational effort. */
export const RETURN_RUN_TEMPLATE_ID = "easy_20";

/** The easy run a return sheet starts: the first one left in the plan's
 *  week, so the sheet and the plan say the same run, else the short one. */
export function returnRunTemplateId(
  runDays: readonly ScheduledRunDay[] | undefined,
  todayKey: string
): string {
  const weekKey = localWeekKey(parseLocalDate(todayKey));
  const next = (runDays ?? [])
    .filter(
      (run) =>
        run.weekKey === weekKey &&
        !!run.date &&
        run.date >= todayKey &&
        !run.completed &&
        (run.status ?? "planned") === "planned"
    )
    .sort((a, b) => a.date!.localeCompare(b.date!))[0];
  const template = RUN_TEMPLATES.find(
    (t) => t.id === (next?.userOverride ?? next?.templateId)
  );
  return template?.type === "easy" ? template.id : RETURN_RUN_TEMPLATE_ID;
}

type RunningProfile = TrainingKindProfile &
  Partial<Pick<UserProfile, "raceGoal">>;

/**
 * Whether the plan has running in it, and of which kind.
 *
 * A race counts while its rebuild could run: race prep with a race on the
 * profile, before race day and outside the recovery weeks after it, which
 * are the refusals `realignRacePlan` makes. Any other running on the plan
 * is free (`trainingKind`, the rule `todaySession` offers a free runner's
 * run on): a race over or in its recovery, the starter goal, run days, or
 * free running, which has no planned days.
 */
export function runningPlan(
  profile: RunningProfile | null | undefined,
  programState: ProgramState | null | undefined,
  todayKey: string
): RunningPlan {
  if (!profile) return "none";
  if (profile.runMode === "race_prep" && profile.raceGoal) {
    if (raceIsNear(profile, programState, todayKey)) return "race-near";
    // Asked, and answered: nothing more to greet before the race.
    if (easyRaceChosen(programState, profile.raceGoal.targetDate))
      return "none";
    if (runsAreOff(programState?.runPlan?.pause)) return "none";
    const plan = resolveRunPlan(profile, programState, todayKey);
    if (!plan.isElapsed && !plan.inRecovery) return "race";
    return "free";
  }
  if (runsAreOff(programState?.runPlan?.pause)) return "none";
  return trainingKind(profile, programState).runs ? "free" : "none";
}

/**
 * Whether Home greets this runner, from their plan and the time since their
 * last run.
 *
 * `absence` is null until the runs are read and confirmed by the server: a
 * cached list can be missing the run someone logged on another phone
 * yesterday, and a welcome back to a person who never left is the one
 * thing this must not say.
 */
export function runReturnFrom(
  plan: RunningPlan,
  absence: SportAbsence | null
): RunReturnAssessment {
  if (absence === null)
    return { daysAway: null, dismissKey: null, offer: null };
  const { daysAway, lastDay } = absence;
  return {
    daysAway,
    // A race that has come near is a new question about the same absence.
    dismissKey: plan === "race-near" && lastDay ? `${lastDay}:race` : lastDay,
    offer: offerFor(plan, daysAway),
  };
}

function offerFor(
  plan: RunningPlan,
  daysAway: number | null
): RunReturnOffer | null {
  if (daysAway === null) return null;
  if (plan === "race-near")
    return daysAway >= WELCOME_BACK_DAYS ? "rebuild" : null;
  if (plan === "race")
    return classifyLayoff(daysAway) === "detrained" ? "rebuild" : null;
  if (plan === "free") return daysAway >= WELCOME_BACK_DAYS ? "easy-run" : null;
  return null;
}

/**
 * The absence as the sheet says it: weeks for the first two months, then
 * months, then "more than a year". A count of days invites arithmetic, and
 * fifty weeks reads as a sum rather than a time.
 */
export function returnGap(daysAway: number): string {
  if (daysAway >= 365) return "more than a year";
  if (daysAway < 63) return `about ${Math.round(daysAway / 7)} weeks`;
  return `about ${Math.min(11, Math.round(daysAway / 30.44))} months`;
}
