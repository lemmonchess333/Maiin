import { useMemo, useRef, useState } from "react";
import { firstHardBack } from "@/features/program/returnWeek";
import { ladderPlace, sessionBefore } from "@/features/program/ladderChoice";
import { asksRanAll } from "@/features/program/ranAllOfIt";
import {
  movedToTomorrow,
  type LongRunOffer,
} from "@/features/program/carriedRun";
import { useMondayLiftLine } from "@/features/program/useMondayLiftLine";
import type { ProgramOutcome } from "@/features/program/programOutcome";
import type { ManualMark, ProgramState } from "@/features/program/programTypes";
import type { RollingSessionContext } from "@/features/program/rollingWeeksAhead";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import type { UserProfile } from "@/lib/auth";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { sessionFuelingLine } from "@/lib/fueling";
import { targetHeartRateItems } from "@/lib/hrZones";
import { plannedIntervalPaceSPerKm, withPlannedRest } from "@/lib/intervalRest";
import { profileMaxHr } from "@/lib/maxHeartRate";
import { plannedRunPace } from "@/lib/plannedRunPace";
import { goalDayName } from "@/lib/raceGoalEntry";
import { racePaceWorkFor } from "@/lib/racePace";
import {
  isTimedLongRun,
  returnRunWhy,
  returnSpokenOf,
} from "@/lib/returnRunWhy";
import { earlierRunToPair, type SavedRunDoc } from "@/lib/runClaims";
import { plannedMinutesAt, runDoseLine } from "@/lib/runDose";
import {
  easyRunAdvice,
  prescriptivePaceTableFromFitness,
} from "@/lib/runPaces";
import { resolveRunMoveOptions, swapsPlannedRun } from "@/lib/runReschedule";
import { runSessionAbout, runSessionName } from "@/lib/runSessionAbout";
import {
  isRecoveryRunDay,
  runSessionPresentation,
  weekHoldsQuality,
} from "@/lib/runSessionExplainer";
import {
  getCompletionKind,
  isRunDayComplete,
  type ClaimState,
} from "@/lib/scheduledRunCompletion";
import { skippedRunLabel } from "@/lib/scheduledRunStatus";
import { longRunPaceSPerKm } from "@/lib/sizingPace";
import { resolveTrainingDayForDate } from "@/lib/trainingResolver";
import { RUN_TEMPLATES, isScheduledRaceRunDay } from "@/lib/workoutTemplates";
import { formatShortWeekday } from "@/utils/formatters";

/** A day's run to look over and change, wherever it is drawn: Home's day
 *  sheet (`DayActionContent`) and the run's own page
 *  (`RunSessionContent`). */
export interface RunDayInput {
  /** Called once an action has landed: the sheet closes, a run's page goes
   *  back to Train. */
  onClose: () => void;
  /** Local "YYYY-MM-DD" of the day being managed. */
  dateKey: string;
  profile: UserProfile | null;
  programState: ProgramState | null;
  /** PR-J Q3 chunk B3d: derived completion, the source of truth. Forwarded
   *  to `resolveTrainingDayForDate`, so "Completed" follows a manual mark,
   *  a saved run's claim and a legacy completion alike
   *  (`useClaimMapForProgram`). */
  claimMap: Map<string, ClaimState>;
  /** PR-J Q5 chunk B3f: the saved runs that filled no planned slot, by
   *  their date. One on this run's own day (its distance or its kind did not
   *  match, P74) puts a hint above Mark as done; one earlier in the week can
   *  be counted for it (Eng2 call 2). */
  unclaimedByDate: Map<string, SavedRunDoc[]>;
  overrideRunDay: (idOrDayIndex: string | number, templateId: string) => void;
  /** PR-J Q2 chunk B2: writes `programState.manualCompletions[runDayId]`;
   *  the claim map derives the tick (Q2 P27). */
  markManualComplete: (
    runDayId: string,
    mark?: ManualMark
  ) => Promise<ProgramOutcome>;
  skipRunDay: (idOrDayIndex: string | number) => Promise<ProgramOutcome>;
  /** SESSION-RESTORE-01: a skipped or race_no_show run back to `planned`: a
   *  status reversal only, never a completion. */
  restoreRunDay: (idOrDayIndex: string | number) => Promise<ProgramOutcome>;
  /** RUN-RESCHEDULE-01: one-off move of a planned run to another day
   *  within its week. Preserves identity; only date/dayIndex change. */
  moveRunDay: (
    idOrDayIndex: string | number,
    targetDayIndex: number
  ) => Promise<ProgramOutcome>;
  /** D4: Sunday's long run, as today can offer it (`useClaimMapForProgram`),
   *  the command that puts it on Monday, and the one that puts it back. */
  longRunOffer: LongRunOffer | null;
  carryRunToMonday: (runDayId: string) => Promise<ProgramOutcome>;
  undoCarriedRun: (runDayId: string) => Promise<ProgramOutcome>;
  /** A plan with no race date's weeks, by their Mondays
   *  (`useRollingSessionContexts`, Run24 (3)): a run's reason in the plan's
   *  terms. Without them such a run has none. */
  rollingContexts?: ReadonlyMap<string, RollingSessionContext> | null;
}

/**
 * Everything one planned run's day is and can have done to it, worked out
 * once for the two places that draw it, so the sheet and the page cannot
 * come to disagree. It resolves the day through the shared resolver (PR-0c),
 * as Home's week and Train's card do.
 *
 * What can be done follows the run's status (PR-0b-iii):
 *   - planned                 → move, swap, mark as done, skip
 *   - skipped / race_no_show  → restore (SESSION-RESTORE-01), and Mark as
 *                               done where a run is saved on its day
 *   - completed               → nothing
 *   - a race                  → did not finish, did not start; its template
 *                               is locked and only a saved run completes it
 */
export function useRunDay({
  onClose,
  dateKey,
  profile,
  programState,
  claimMap,
  unclaimedByDate,
  longRunOffer,
  rollingContexts = null,
  ...commands
}: RunDayInput) {
  const unit = useDistanceUnit();
  const todayKey = useLocalDateKey();
  const mondayLift = useMondayLiftLine(programState, profile, todayKey);

  /* One action at a time, and each once: its buttons are disabled while
   * its command is on its way, so a second tap cannot run it again or,
   * on a run's page, go back twice and past Train. The ref holds it
   * between two taps that land before the disabled state draws. */
  const acting = useRef(false);
  const [pending, setPending] = useState(false);
  const act = async (command: () => Promise<unknown>) => {
    if (acting.current) return;
    acting.current = true;
    setPending(true);
    try {
      await command();
      onClose();
    } finally {
      acting.current = false;
      setPending(false);
    }
  };

  const { run } = useMemo(
    () =>
      resolveTrainingDayForDate({
        dateKey,
        profile,
        programState,
        currentWeekKey: localWeekKey(parseLocalDate(todayKey)),
        claimMap,
      }),
    [dateKey, profile, programState, todayKey, claimMap]
  );
  const { runDay } = run;
  const runPlan = programState?.runPlan;
  const fitness = profile?.runFitness;

  // ── What the run is ──────────────────────────────────────────────
  const rawTemplate = runDay
    ? (RUN_TEMPLATES.find(
        (t) => t.id === (runDay.userOverride || runDay.templateId)
      ) ?? null)
    : null;
  const intervalPace = plannedIntervalPaceSPerKm(fitness);
  // Deep dive D15: with the rest this runner's repeats are given.
  const template = rawTemplate && withPlannedRest(rawTemplate, intervalPace);
  // Run21 (2): a long run that finishes at race pace says so, by the
  // launch's own gate.
  const racePace = racePaceWorkFor(template, profile, runPlan);
  const easyAdvice = easyRunAdvice(prescriptivePaceTableFromFitness(fitness));
  // F3: the first hard session back from three weeks off is run by feel. A
  // tempo at the goal pace keeps the goal's.
  const byFeel =
    racePace?.kind !== "tempo" && firstHardBack(programState, runDay);
  // Run21 (5): a long run's minutes at the runner's own pace. Its distance
  // and its minutes are two facts, so a line can break between them.
  const longRunPace = longRunPaceSPerKm(profile, runPlan);
  const dose = template
    ? runDoseLine(template, longRunPace, intervalPace, unit)
        .split(" · ")
        .filter(Boolean)
    : [];
  const pace = plannedRunPace(template, { fitness, racePace, byFeel }, unit);
  // The companion to the pace: from the measured max, else the age's
  // estimate, and none where neither is known or the run goes by feel.
  const heartRate = (short: boolean): string[] =>
    !template || byFeel
      ? []
      : targetHeartRateItems(template.type, profileMaxHr(profile).maxHr, {
          raceDistanceKm: template.config.targetDistanceKm,
          short,
        });
  // Run21 (2): the session's one feel line.
  const feel = template
    ? runSessionAbout(template, {
        racePace,
        timedForNow: isTimedLongRun(runDay),
        easyAdvice,
      }).feel
    : null;
  // A8: fuelling for a run of 75 minutes or more, from the minutes its dose
  // gives it.
  const fuelling = template
    ? sessionFuelingLine(plannedMinutesAt(template, longRunPace))
    : null;
  // WAVE1-EXPLAIN (A5): one honest sentence from the plan's REAL phase.
  // Null for a run with no plan behind it.
  const why =
    template && runDay
      ? runSessionPresentation({
          type: template.type,
          templateId: template.id,
          currentWeek: runPlan?.currentWeek,
          totalWeeks: runPlan?.totalWeeks,
          shortBase: runPlan?.shortBase,
          distance: runPlan?.raceGoal?.distance ?? profile?.raceGoal?.distance,
          weekHasQuality: weekHoldsQuality(
            programState?.runDays,
            runDay.weekKey
          ),
          racePace: racePace?.kind,
          inRecovery: isRecoveryRunDay(runPlan, runDay.date),
          rolling: runDay.weekKey ? rollingContexts?.get(runDay.weekKey) : null,
          returning: returnRunWhy(
            runDay,
            programState?.runDays,
            returnSpokenOf(runPlan),
            unit,
            byFeel
          ),
        }).purpose
      : null;

  // ── Where it stands ──────────────────────────────────────────────
  /* RUN-RACE-GUARD-01: by the day's IMMUTABLE race identity first. A race
     swapped to an easy template must not stop reading as one, or it could be
     erased and marked done as an ordinary run. */
  const isRace =
    (!!runDay && isScheduledRaceRunDay(runDay)) || template?.type === "race";
  const goalDay = goalDayName(profile?.raceGoal);
  /* Q2 P24: a mark by hand and a saved run say which they are, and a run
     done on another day says the day ("Done Mon"), as the plan page does. */
  const claim = runDay?.id ? claimMap.get(runDay.id) : undefined;
  const ranOn = claim?.claimedRunDate;
  const status: { label: string; done: boolean } | null = run.isCompleted
    ? {
        done: true,
        label:
          ranOn && ranOn !== dateKey
            ? `Done ${formatShortWeekday(parseLocalDate(ranOn))}`
            : runDay?.id && getCompletionKind(runDay.id, claimMap) === "manual"
              ? "Marked complete"
              : "Completed",
      }
    : run.status === "skipped"
      ? { done: false, label: skippedRunLabel(runDay) }
      : run.status === "race_no_show"
        ? { done: false, label: `${goalDay} passed` }
        : null;
  /** Still to run, so there is something to change. */
  const open = run.isStartable && !run.isCompleted;

  // ── What can be done ─────────────────────────────────────────────
  const id = runDay?.id ?? runDay?.dayIndex ?? 0;
  /* Q5 P74: a run is saved on this day and did not fill the plan's (too
     short, or another kind). Never offered for a race, which only a saved
     race completes (Q1 P4, Q2 P21). */
  const extraToday = (unclaimedByDate.get(dateKey)?.length ?? 0) > 0;
  const earlier = useMemo(
    () => earlierRunToPair(dateKey, unclaimedByDate),
    [dateKey, unclaimedByDate]
  );
  /* Eng2 call 2: a planned run with none of its own, in a week with an
     unplanned run on an earlier day, offers that run in place of Mark as
     done. The app never pairs it itself. */
  const pairWith = open && !extraToday && earlier?.date ? earlier : null;
  /* Q5 P86: a run skipped and then run after all can still be marked. */
  const canMark =
    !run.isCompleted &&
    !isRace &&
    (run.isStartable || (run.status === "skipped" && extraToday));
  const canRestore = run.status === "skipped" || run.status === "race_no_show";

  // The days this run can go to: free ones, and the ones whose own run
  // would take its place (D4).
  const moveOptions = runDay
    ? resolveRunMoveOptions({
        source: runDay,
        runDays: programState?.runDays ?? [],
        lastWeeks: programState?.runWeekHistory,
        weekSchedule: profile?.weekSchedule ?? [],
        todayKey,
        doneIds: new Set(
          [...claimMap.keys()].filter((key) => isRunDayComplete(key, claimMap))
        ),
      })
    : [];
  const swaps = moveOptions
    .filter(swapsPlannedRun)
    .sort((a, b) => a.date.localeCompare(b.date));
  // Sunday's long run can wait for Monday, and once there goes back or
  // stays: Tuesday is a new week's.
  const tomorrow =
    longRunOffer?.when === "tomorrow" && longRunOffer.run.id === runDay?.id
      ? longRunOffer
      : null;
  const mondayType = profile?.weekSchedule?.find((d) => d.day === 1)?.type;

  // E2: on a ladder of stages, the session before the plan's own, one tap
  // away, and the ladder's sessions first in the list under it.
  const ladder = ladderPlace(
    programState,
    profile,
    runDay?.weekKey ?? localWeekKey(parseLocalDate(dateKey))
  );
  const own = ladder?.sessions[ladder.stage - 1] ?? null;
  const last = sessionBefore(ladder);
  const nameOf = (templateId: string | null) =>
    RUN_TEMPLATES.find((t) => t.id === templateId)?.name ?? "";
  const repeatsLast = !!last && template?.id === last;
  const repeatLast =
    open && last && own && (repeatsLast || template?.id === own)
      ? {
          templateId: repeatsLast ? own : last,
          label: repeatsLast ? `Back to ${nameOf(own)}` : "Repeat last session",
          note: repeatsLast
            ? `${nameOf(last)} again doesn’t count towards moving on.`
            : `${nameOf(last)} in place of ${nameOf(own)}. It doesn’t count towards moving on.`,
        }
      : null;

  return {
    unit,
    dateKey,
    isToday: dateKey === todayKey,
    todayKey,
    pending,
    act,
    run,
    runDay,
    id,
    template,
    name: runSessionName(template, racePace, unit),
    racePace,
    easyAdvice,
    byFeel,
    dose,
    pace,
    heartRate,
    feel,
    fuelling,
    why,
    isRace,
    goalDay,
    status,
    open,
    /** The saved run that filled this one, to open. */
    savedRunId: claim?.claimedSavedRunId,
    canMark,
    canRestore,
    extraToday,
    pairWith,
    /** A mark that counts a saved run asks nothing: that run has its
     *  answer. A run-walk session's asks how it went first. */
    markAsksRanAll:
      !pairWith &&
      asksRanAll(
        runDay?.userOverride || runDay?.templateId,
        runPlan?.mode === "starter"
      ),
    repeatLast,
    moveOptions,
    swaps,
    tomorrow,
    /** Monday holds a run of its own, which Sunday's would replace. */
    mondayRuns: mondayType === "run" || mondayType === "both",
    mondayLift,
    carried: runDay?.carried,
    swapTemplates: [
      ...(ladder?.sessions ?? []).flatMap(
        (key) => RUN_TEMPLATES.find((t) => t.id === key) ?? []
      ),
      ...RUN_TEMPLATES.filter(
        (t) => t.type !== "race" && !ladder?.sessions.includes(t.id)
      ),
    ],
    /** D4: Monday is offered Sunday's long run, or Sunday's is on tomorrow. */
    longRunOffer,
    moved:
      dateKey === todayKey ? movedToTomorrow(programState, todayKey) : null,
    runDays: programState?.runDays ?? [],
    commands,
  };
}

export type RunDay = ReturnType<typeof useRunDay>;

/** Whether the run has a row to draw (`RunDayRows`): a finished one has
 *  none, nor has a skipped one whose restore is on the page's own card. */
export function hasRunDayRows(day: RunDay, restoreElsewhere = false): boolean {
  return (
    !!day.runDay &&
    (day.open || day.canMark || (day.canRestore && !restoreElsewhere))
  );
}
