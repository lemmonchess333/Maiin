import { nameWithOffer } from "@/lib/offeredTrial";
import OfferedTrialButton from "@/components/run/OfferedTrialButton";
import { liftDayNameIn } from "@/lib/liftDayLabel";
import { firstHardBack } from "@/features/program/returnWeek";
import {
  isTimedLongRun,
  returnRunWhy,
  returnSpokenOf,
} from "@/lib/returnRunWhy";
import { plannedIntervalPaceSPerKm, withPlannedRest } from "@/lib/intervalRest";
import RunPlanPurpose from "@/components/run/RunPlanPurpose";
import LiftPurpose from "@/components/program/LiftPurpose";
/**
 * One day's training to manage: the run (and on Home the lift), why it is
 * in the week, and what can be done to it. Drawn in two places:
 *
 *   - `DayActionSheet`, Home's day sheet, opened from DayPeekCard's
 *     "Manage day": the whole day, run and lift. Home stays
 *     glance-first; the sheet handles the editing.
 *   - A run's own page (`/program/run/:date`, TrainWk1 call 2), opened
 *     from the ⋯ on Train's run card: the run alone.
 *   - (The lift's own page carries a lift's skip, with SkipConfirmSheet;
 *     this does not compete with that flow.)
 *
 * These are the only path to manual completion, a run's skip and a day's
 * restore outside Settings's retake-onboarding flow.
 *
 * Status-aware rules (PR-0b-iii):
 *   - planned                       → template swap + Skip + Mark complete
 *   - skipped / race_no_show        → locked badge + Restore action
 *                                     (SESSION-RESTORE-01: a skip is reversible)
 *   - completed_*                   → locked badge, no actions
 *   - race_completed_unlinked       → passive copy, no actions
 *
 * It resolves the day via the shared trainingResolver
 * (PR-0c) so it agrees with Home's WeekStrip + DayPeekCard about
 * what's training for the given date.
 */

import { useMemo, useRef, useState } from "react";
import SectionLabel from "@/components/ui/SectionLabel";
import MetaLine from "@/components/ui/MetaLine";
import Select from "@/components/ui/Select";
import {
  ArrowLeftRight,
  CalendarDays,
  Check,
  RotateCcw,
  TriangleAlert,
  X,
} from "lucide-react";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { cn } from "@/lib/utils";
import {
  RUN_TEMPLATES,
  isRunWalkTemplateId,
  isScheduledRaceRunDay,
  isTimeTrialTemplateId,
} from "@/lib/workoutTemplates";
import {
  isRecoveryRunDay,
  runSessionPresentation,
  weekHoldsQuality,
} from "@/lib/runSessionExplainer";
import { runSessionAbout, runSessionName } from "@/lib/runSessionAbout";
import { racePaceWorkFor } from "@/lib/racePace";
import { sessionFuelingLine } from "@/lib/fueling";
import { runTemplateName, sessionPaceDisplay } from "@/lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import {
  prescriptivePaceTableFromFitness,
  easyRunAdvice,
  resolveSessionPaces,
  raceDistanceKeyFromKm,
} from "@/lib/runPaces";
import { plannedMinutesAt, runDoseLine } from "@/lib/runDose";
import { longRunPaceSPerKm } from "@/lib/sizingPace";
import { targetHeartRateItems } from "@/lib/hrZones";
import { profileMaxHr } from "@/lib/maxHeartRate";
import {
  formatShortWeekday,
  formatShortWeekdayDayMonth,
  formatWeekday,
} from "@/utils/formatters";
import { parseLocalDate, localWeekKey } from "@/lib/dateHelpers";
import {
  resolveRunMoveOptions,
  swapsPlannedRun,
  type MoveWarning,
} from "@/lib/runReschedule";
import { runCalled } from "@/lib/crowdedWeek";
import {
  movedToTomorrow,
  type LongRunOffer,
} from "@/features/program/carriedRun";
import { useMondayLiftLine } from "@/features/program/useMondayLiftLine";
import LongRunNotice from "@/components/program/LongRunNotice";
import {
  resolveTrainingDayForDate,
  type ResolvedLift,
} from "@/lib/trainingResolver";
import { skippedRunLabel } from "@/lib/scheduledRunStatus";
import { hasHybridInterference } from "@/lib/runProgrammeViewModel";
import {
  getCompletionKind,
  isRunDayComplete,
  type ClaimState,
} from "@/lib/scheduledRunCompletion";
import { earlierRunToPair, type SavedRunDoc } from "@/lib/runClaims";
import type { UserProfile } from "@/lib/auth";
import type { RollingSessionContext } from "@/features/program/rollingWeeksAhead";
import type { ManualMark, ProgramState } from "@/features/program/programTypes";
import { ladderPlace, sessionBefore } from "@/features/program/ladderChoice";
import {
  asksRanAll,
  RAN_ALL_OPTIONS,
  RAN_ALL_QUESTION,
} from "@/features/program/ranAllOfIt";
import type { ProgramOutcome } from "@/features/program/programOutcome";
import { Button } from "@/components/ui/Button";
import { cardClasses } from "@/components/ui/cardClasses";
import { Collapse } from "@/components/ui/Collapse";
import { IconButton } from "@/components/ui/IconButton";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { goalDayName } from "@/lib/raceGoalEntry";

export interface DayActionContentProps {
  /** Called once an action has landed, and by the close button: the sheet
   *  closes, a run's page goes back to Train. */
  onClose: () => void;
  /** The sheet's own close button. A page has its way back in its header. */
  showClose?: boolean;
  /** Local "YYYY-MM-DD" of the day being managed. */
  dateKey: string;
  profile: UserProfile | null;
  programState: ProgramState | null;
  /** PR-J Q3 chunk B3d — derived completion source of truth.
   *  Forwarded to the shared `resolveTrainingDayForDate` call so
   *  the sheet's "Completed" badge tracks manual / saved-run-claim
   *  / legacy completions uniformly. Wired via `useClaimMapForProgram` in
   *  the parent (ProgrammeRunSection). Closes the last resolver
   *  back-compat fallback B3c left open. */
  claimMap: Map<string, ClaimState>;
  /** PR-J Q5 chunk B3f — unclaimed-runs selector. Used to detect
   *  the same-date paradox (P74): when a planned slot remains
   *  unclaimed but a saved run for the same date IS present as an
   *  extra (distance-fail or bucket-fail), surface a contextual
   *  hint above the Mark complete button so the user can resolve
   *  the friction with one tap. Wired via `useClaimMapForProgram` in the
   *  parent. */
  unclaimedByDate: Map<string, SavedRunDoc[]>;
  overrideRunDay: (idOrDayIndex: string | number, templateId: string) => void;
  /** PR-J Q2 chunk B2: replaces the deleted completeRunDay.
   *  Writes to programState.manualCompletions[runDayId]; derivation
   *  surfaces ✅ via the claim map (Q2 P27). */
  markManualComplete: (
    runDayId: string,
    mark?: ManualMark
  ) => Promise<ProgramOutcome>;
  skipRunDay: (idOrDayIndex: string | number) => Promise<ProgramOutcome>;
  skipWorkoutDay: (dayIndex: number) => Promise<ProgramOutcome>;
  /** SESSION-RESTORE-01: reverse a skip. Restores a skipped /
   *  race_no_show run slot (restoreRunDay) or a skipped lift day
   *  (restoreWorkoutDay) back to `planned` — a status reversal only,
   *  never a completion. */
  restoreRunDay: (idOrDayIndex: string | number) => Promise<ProgramOutcome>;
  restoreWorkoutDay: (dayIndex: number) => Promise<ProgramOutcome>;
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
  /** Which blocks to surface.
   *
   *  - "day" (default) — the whole-day manager: run + lift blocks. Used by
   *    Home, which is the sport-agnostic daily glance, so "manage Monday"
   *    legitimately means "manage everything on Monday".
   *  - "run" — run block only. A run's own page: its `…` lives on a run card
   *    inside Train's run-scoped surface, so handing back a lift block would
   *    break that partition (and the lift has its own page with richer
   *    management). Lift skipping from a run was never the job of this
   *    affordance. */
  scope?: "day" | "run";
  /** The day's lift, as Home's week lays it out (`manageLiftOn`): the one
   *  the day card names, so Skip skips the session Home shows there, and a
   *  passed day's skipped lift can be restored there. Absent reads as no
   *  lift: a sheet scoped to the run shows none. */
  lift?: ResolvedLift;
  /** A plan with no race date's weeks, by their Mondays
   *  (`useRollingSessionContexts`, Run24 (3)): a run's reason in the plan's
   *  terms. Home and Train pass them; without them such a run has none. */
  rollingContexts?: ReadonlyMap<string, RollingSessionContext> | null;
}

/** What a swap trades off, in the picker's few words. */
const SWAP_WARNING: Record<MoveWarning, string> = {
  clashes_lift: "Puts a hard run on a lift day.",
  beside_hard: "Puts two hard runs on days in a row.",
};

const NO_LIFT: ResolvedLift = {
  index: null,
  workout: null,
  status: "none",
  isTerminal: false,
  isStartable: false,
};

export default function DayActionContent({
  onClose,
  showClose = false,
  dateKey,
  profile,
  programState,
  claimMap,
  unclaimedByDate,
  overrideRunDay,
  markManualComplete,
  skipRunDay,
  skipWorkoutDay,
  restoreRunDay,
  restoreWorkoutDay,
  moveRunDay,
  longRunOffer,
  carryRunToMonday,
  undoCarriedRun,
  scope = "day",
  lift = NO_LIFT,
  rollingContexts = null,
}: DayActionContentProps) {
  const unit = useDistanceUnit();
  const todayKey = useLocalDateKey();
  const mondayLift = useMondayLiftLine(programState, profile, todayKey);
  // RUN-RESCHEDULE-01: reveal the destination-day picker inline.
  const [showMovePicker, setShowMovePicker] = useState(false);
  // Mark as done, on a run-walk session, asks how it went first.
  const [askingRanAll, setAskingRanAll] = useState(false);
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
  // The resolver is the single source of truth for what training
  // exists on this date. Same call Home and Programme Today make
  // (PR-0c), so the sheet inherits the date/weekKey-aware runDay
  // matching, the lift-index mapping, and the status-aware flags.
  const resolved = useMemo(() => {
    return resolveTrainingDayForDate({
      dateKey,
      profile,
      programState,
      currentWeekKey: localWeekKey(parseLocalDate(todayKey)),
      claimMap,
    });
  }, [dateKey, profile, programState, todayKey, claimMap]);

  const dayLabel = useMemo(
    () => formatShortWeekdayDayMonth(parseLocalDate(dateKey)),
    [dateKey]
  );

  // Q5 P74 same-date paradox (chunk B3f). When a saved run exists
  // for THIS date but didn't claim a planned slot (distance-fail or
  // quality-bucket-fail), the run sits in `unclaimedByDate` keyed
  // by its date. Surface a contextual hint so the user can resolve
  // by marking the slot manually. Race day is excluded at the
  // render site (Q1 P4 / Q2 P21 — race-day completion is real-
  // saved-run-only).
  const hasSameDateExtra = useMemo(() => {
    const extras = unclaimedByDate.get(dateKey);
    return !!extras && extras.length > 0;
  }, [dateKey, unclaimedByDate]);

  // Eng2 call 2: a planned run with none of its own, in a week with an
  // unplanned run on an earlier day, offers that run in place of Mark as
  // done ("Count Monday's run for this"). The app never pairs it itself.
  const earlierRun = useMemo(
    () => earlierRunToPair(dateKey, unclaimedByDate),
    [dateKey, unclaimedByDate]
  );

  const { run } = resolved;
  const hasLift = lift.workout !== null && lift.index !== null;
  // The earlier run, offered in place of Mark as done: only for a planned
  // run with none on its own day.
  const pairWith =
    run.isStartable && !hasSameDateExtra && earlierRun?.date
      ? earlierRun
      : null;
  const hasRun = run.runDay !== null;
  // The days this run can go to: free ones, and the ones whose own run
  // would take its place (D4).
  const moveOptions = run.runDay
    ? resolveRunMoveOptions({
        source: run.runDay,
        runDays: programState?.runDays ?? [],
        lastWeeks: programState?.runWeekHistory,
        weekSchedule: profile?.weekSchedule ?? [],
        todayKey,
        doneIds: new Set(
          [...claimMap.keys()].filter((id) => isRunDayComplete(id, claimMap))
        ),
      })
    : [];
  const swaps = moveOptions
    .filter(swapsPlannedRun)
    .sort((a, b) => a.date.localeCompare(b.date));
  // Moved from here to tomorrow: Sunday's page says so, with the way back.
  const moved =
    dateKey === todayKey ? movedToTomorrow(programState, todayKey) : null;
  // Sunday's long run can wait for Monday, and once there goes back or
  // stays: Tuesday is a new week's.
  const tomorrow =
    longRunOffer?.when === "tomorrow" && longRunOffer.run.id === run.runDay?.id
      ? longRunOffer
      : null;
  const mondayType = profile?.weekSchedule?.find((d) => d.day === 1)?.type;
  const carried = run.runDay?.carried;
  // A mark that counts a saved run asks nothing: that run has its answer.
  const markAsksRanAll =
    !pairWith &&
    asksRanAll(
      run.runDay?.userOverride || run.runDay?.templateId,
      programState?.runPlan?.mode === "starter"
    );
  // Run-scoped invocations (Programme Run tab) never surface the lift block —
  // see the `scope` prop doc. Home keeps the full whole-day view.
  const showLift = scope === "day" && hasLift;
  const selectedRunTemplate = run.runDay
    ? RUN_TEMPLATES.find(
        (t) => t.id === (run.runDay?.userOverride || run.runDay?.templateId)
      )
    : null;
  // E2: on a ladder of stages, the session before the plan's own, one tap
  // away, and the ladder's sessions first in the list under it.
  const ladder = ladderPlace(
    programState,
    profile,
    run.runDay?.weekKey ?? localWeekKey(parseLocalDate(dateKey))
  );
  const ownSession = ladder?.sessions[ladder.stage - 1] ?? null;
  const lastSession = sessionBefore(ladder);
  const repeatsLast = !!lastSession && selectedRunTemplate?.id === lastSession;
  const lastSessionTo =
    run.isStartable && lastSession
      ? selectedRunTemplate?.id === ownSession
        ? lastSession
        : repeatsLast
          ? ownSession
          : null
      : null;
  const nameOf = (id: string | null) =>
    RUN_TEMPLATES.find((t) => t.id === id)?.name ?? "";
  const swapTemplates = [
    ...(ladder?.sessions ?? []).flatMap(
      (id) => RUN_TEMPLATES.find((t) => t.id === id) ?? []
    ),
    ...RUN_TEMPLATES.filter(
      (t) => t.type !== "race" && !ladder?.sessions.includes(t.id)
    ),
  ];
  // Run21 (2): a long run that finishes at race pace says so, by the
  // launch's own gate.
  const selectedRacePace = racePaceWorkFor(
    selectedRunTemplate,
    profile,
    programState?.runPlan
  );
  // Adaptive Paces: the user's personalised pace for this session, appended to
  // the meta pill (e.g. "10km · 5:25–5:45 /km"). Band-first via the shared
  // sessionPaceDisplay rule (the range is the honest coaching target; singles
  // only for race pace). Null when there's no benchmark, for run-walk,
  // which is run by feel (Run20 (5)), and for a time trial, whose run is how
  // its pace is found (Run24 (4)).
  const easyAdvice = easyRunAdvice(
    prescriptivePaceTableFromFitness(profile?.runFitness)
  );
  // F3: the first hard session back from three weeks off is run by feel. A
  // tempo at the goal pace keeps the goal's.
  const byFeel =
    selectedRacePace?.kind !== "tempo" &&
    firstHardBack(programState, run.runDay);
  const selectedRunPace: string | null = (() => {
    if (
      !selectedRunTemplate ||
      byFeel ||
      isRunWalkTemplateId(selectedRunTemplate.id) ||
      isTimeTrialTemplateId(selectedRunTemplate.id)
    )
      return null;
    // A2: a tempo at the goal pace shows that pace, the one the run will
    // set, with or without a benchmark.
    if (selectedRacePace?.kind === "tempo") {
      return sessionPaceDisplay(
        { targetPace: Math.round(selectedRacePace.goalPaceS) },
        unit
      );
    }
    const table = prescriptivePaceTableFromFitness(profile?.runFitness ?? null);
    if (!table) return null;
    return sessionPaceDisplay(
      resolveSessionPaces(selectedRunTemplate.type, table, {
        raceDistanceKey: raceDistanceKeyFromKm(
          selectedRunTemplate.config.targetDistanceKm
        ),
      }),
      unit
    );
  })();
  // Its distance, minutes and pace, each its own fact, so the line breaks
  // between them.
  const selectedRunMeta: string[] = selectedRunTemplate
    ? [
        // Run21 (5): a long run's minutes at the runner's own pace.
        ...runDoseLine(
          selectedRunTemplate,
          longRunPaceSPerKm(profile, programState?.runPlan),
          plannedIntervalPaceSPerKm(profile?.runFitness),
          unit
        )
          .split(" · ")
          .filter(Boolean),
        ...(selectedRunPace ? [selectedRunPace] : []),
      ]
    : [];
  // Its fuelling, from the minutes that line gives it.
  const selectedRunFueling = selectedRunTemplate
    ? sessionFuelingLine(
        plannedMinutesAt(
          selectedRunTemplate,
          longRunPaceSPerKm(profile, programState?.runPlan)
        )
      )
    : null;
  // Target heart rate, the companion to the pace target.
  // Uses the measured max HR, else the age estimate; null when neither exists
  // (then we just don't show the pill — the pace pill still stands alone).
  const selectedRunHr: string[] = (() => {
    // The first hard run back is by feel: no pace, and no heart rate.
    if (!selectedRunTemplate || byFeel) return [];
    const { maxHr } = profileMaxHr(profile);
    return targetHeartRateItems(selectedRunTemplate.type, maxHr, {
      raceDistanceKm: selectedRunTemplate.config.targetDistanceKm,
    });
  })();
  // WAVE1-EXPLAIN (roadmap A5): one honest "why this session" sentence,
  // derived from the plan's REAL phase — null for freeform/extras, and the
  // line simply doesn't render.
  const selectedRunWhy: string | null = (() => {
    if (!selectedRunTemplate || !run.runDay) return null;
    const rp = programState?.runPlan;
    return runSessionPresentation({
      type: selectedRunTemplate.type,
      templateId: selectedRunTemplate.id,
      currentWeek: rp?.currentWeek,
      totalWeeks: rp?.totalWeeks,
      shortBase: rp?.shortBase,
      distance: rp?.raceGoal?.distance ?? profile?.raceGoal?.distance,
      weekHasQuality: weekHoldsQuality(
        programState?.runDays,
        run.runDay.weekKey
      ),
      racePace: selectedRacePace?.kind,
      inRecovery: isRecoveryRunDay(rp, run.runDay.date),
      rolling: run.runDay.weekKey
        ? rollingContexts?.get(run.runDay.weekKey)
        : null,
      returning: returnRunWhy(
        run.runDay,
        programState?.runDays,
        returnSpokenOf(rp),
        unit,
        byFeel
      ),
    }).purpose;
  })();
  // Race-day detection by TEMPLATE TYPE, not by `templateId === "race"`.
  // Race templates have ids like `5k_race` / `marathon_race` (never the
  // literal "race"), so the old string-equality check was always false —
  // the DNF/DNS variant never rendered and manual-complete was never
  // suppressed on real race days. Resolving the template and reading its
  // `type` is the correct, id-agnostic gate (Q1 P4 / Q2 P21).
  //
  // RUN-RACE-GUARD-01: prefer the day's IMMUTABLE race identity
  // (`runDay.type === "race"`) over the currently-resolved template.
  // Otherwise a race overridden to an easy template stops reading as a
  // race — which re-enabled the swap and un-hid Mark complete, letting
  // the race be silently erased. The writers refuse the same, so this
  // is defence-in-depth that also keeps the correct race UI showing.
  const isRaceTemplate =
    (!!run.runDay && isScheduledRaceRunDay(run.runDay)) ||
    selectedRunTemplate?.type === "race";

  /* Hybrid interference heads-up (runScheduler's "UI can flag it" note,
     finally wired). Quality run + lift on one day → one calm line; only
     on the full-day sheet (the run-scoped sheet has no lift context). */
  const interference =
    scope === "day" &&
    hasHybridInterference({
      hasLift,
      runType: selectedRunTemplate?.type ?? null,
    });

  return (
    <>
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <SectionLabel>
            {scope === "run" ? "Manage run" : "Manage day"}
          </SectionLabel>
          <p className="text-base font-semibold text-foreground mt-0.5">
            {dayLabel}
          </p>
        </div>
        {showClose && (
          <IconButton
            onClick={onClose}
            aria-label="Close"
            icon={<X />}
            className="-m-1.5 text-muted-foreground"
          />
        )}
      </div>

      {/* Empty state — nothing to manage in this scope. */}
      {!moved && (scope === "run" ? !hasRun : !showLift && !hasRun) && (
        <p className="text-sm text-muted-foreground py-4 text-center">
          {scope === "run"
            ? "No run scheduled for this day."
            : "Nothing scheduled for this day."}
        </p>
      )}

      {/* Hybrid interference heads-up — quality run + lift share this
          day (the scheduler avoids it when it can; when it can't, flag
          it calmly). Warning register per the design rules, one line,
          no action required. */}
      {interference && (
        <p className="flex items-start gap-2 text-xs text-warning-strong leading-relaxed px-1">
          <TriangleAlert
            className="size-3.5 mt-0.5 shrink-0"
            aria-hidden="true"
          />
          A quality run and a lift share this day. If you’re tired, go easier on
          one.
        </p>
      )}

      {/* D4: Monday's page and Home's sheet offer Sunday's long run here,
          above the run it would take the place of, and Sunday's page the way
          back from tomorrow. */}
      {dateKey === todayKey && (moved || longRunOffer?.when === "today") && (
        <LongRunNotice
          offer={longRunOffer}
          moved={moved}
          liftLine={mondayLift}
          unit={unit}
          onCarry={(id) => act(() => carryRunToMonday(id))}
          onUndo={(id) => act(() => undoCarriedRun(id))}
        />
      )}

      {/* Run section */}
      {hasRun && run.runDay && (
        <section
          aria-label="Run actions"
          className={cardClasses({
            size: "hero",
            tone: "flat",
            className: "space-y-4",
          })}
        >
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1 basis-40">
              <div className="flex items-center gap-1.5">
                <RunIcon
                  className="size-4 text-running shrink-0"
                  aria-hidden="true"
                />
                <SectionLabel>Run</SectionLabel>
              </div>
              <p className="text-h3 font-bold text-foreground text-balance mt-0.5">
                {nameWithOffer(
                  runSessionName(selectedRunTemplate, selectedRacePace, unit),
                  run.runDay
                )}
              </p>
              {/* Run21 (2): the session's one feel line. Its shape is
                  "What it is", in "Why this run" below. */}
              {selectedRunTemplate && (
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                  {
                    runSessionAbout(selectedRunTemplate, {
                      racePace: selectedRacePace,
                      timedForNow: isTimedLongRun(run.runDay),
                      easyAdvice,
                    }).feel
                  }
                </p>
              )}
              <RunPlanPurpose
                purpose={selectedRunWhy}
                template={
                  selectedRunTemplate &&
                  withPlannedRest(
                    selectedRunTemplate,
                    plannedIntervalPaceSPerKm(profile?.runFitness)
                  )
                }
                racePace={selectedRacePace}
                easyAdvice={easyAdvice}
                run={run.runDay}
                runDays={programState?.runDays ?? []}
              />
              {/* A8: consensus fueling guidance for 75-min+ sessions —
                  one line, same register as the explainer above. */}
              {selectedRunFueling && (
                <p className="text-xs text-muted-foreground mt-1.5 leading-snug">
                  {selectedRunFueling}
                </p>
              )}
              {selectedRunMeta.length + selectedRunHr.length > 0 && (
                /* Distance/duration and the HR zone are facts about the
                   session, so they read as one line — the same MetaLine
                   the command card uses — not as two pills. */
                <MetaLine
                  size="xs"
                  className="mt-2"
                  items={[...selectedRunMeta, ...selectedRunHr]}
                />
              )}
            </div>
            <div className="shrink-0 pt-1">
              {run.isCompleted &&
                (() => {
                  // Q2 P24 — distinguish manual ✅ vs real ✅ in the
                  // sheet's status badge. Real / legacy → solid
                  // "Completed". Manual → dimmed "Marked complete"
                  // so the user can tell which source flipped the
                  // slot when they reopen the sheet.
                  const runDayId = run.runDay?.id;
                  const completionKind = runDayId
                    ? getCompletionKind(runDayId, claimMap)
                    : null;
                  const isManual = completionKind === "manual";
                  // A run done on another day says which, as the plan
                  // page does ("Done Mon"): a day late, or paired.
                  const ranOn = runDayId
                    ? claimMap.get(runDayId)?.claimedRunDate
                    : undefined;
                  return (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
                      <Check
                        className="size-3.5 text-success-strong"
                        aria-hidden="true"
                      />
                      {ranOn && ranOn !== dateKey
                        ? `Done ${formatShortWeekday(parseLocalDate(ranOn))}`
                        : isManual
                          ? "Marked complete"
                          : "Completed"}
                    </span>
                  );
                })()}
              {run.status === "skipped" && (
                <span className="text-xs font-medium text-muted-foreground">
                  {skippedRunLabel(run.runDay)}
                </span>
              )}
              {run.status === "race_no_show" && (
                <span className="text-xs font-medium text-muted-foreground">
                  {goalDayName(profile?.raceGoal)} passed
                </span>
              )}
            </div>
          </div>

          {/* PR-D: reconciliation branch removed alongside the
              drop of `race_completed_unlinked`. The reconciliation
              pattern still works — RunSummary's "Mark scheduled
              run complete" flow now transitions directly to
              completed_exact (or recovers from race_no_show
              under the updated LEGAL_TRANSITIONS). No
              intermediate status is needed. */}
          <>
            {run.isStartable && (
              <OfferedTrialButton
                run={run.runDay}
                disabled={pending}
                onSwap={overrideRunDay}
              />
            )}
            {lastSessionTo && (
              <div className="space-y-1">
                <Button
                  variant="secondary"
                  fullWidth
                  disabled={pending}
                  onClick={() =>
                    overrideRunDay(
                      run.runDay!.id ?? run.runDay!.dayIndex,
                      lastSessionTo
                    )
                  }
                >
                  {repeatsLast
                    ? `Back to ${nameOf(ownSession)}`
                    : "Repeat last session"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  {repeatsLast
                    ? `${nameOf(lastSession)} again doesn’t count towards moving on.`
                    : `${nameOf(lastSession)} in place of ${nameOf(ownSession)}. It doesn’t count towards moving on.`}
                </p>
              </div>
            )}
            {/* Template swap — enabled only when startable AND not a
                race. RUN-RACE-GUARD-01: a race's template is locked so
                its identity can't be swapped away and completed as an
                ordinary run, and an ordinary run cannot swap into a race. */}
            <label className="block">
              <SectionLabel as="span">Template</SectionLabel>
              <Select
                className="mt-1"
                value={run.runDay.userOverride || run.runDay.templateId}
                onChange={(e) =>
                  overrideRunDay(
                    run.runDay!.id ?? run.runDay!.dayIndex,
                    e.target.value
                  )
                }
                disabled={!run.isStartable || isRaceTemplate}
                aria-label={
                  isRaceTemplate
                    ? `${goalDayName(profile?.raceGoal)} · template locked`
                    : run.isStartable
                      ? "Run template"
                      : `${run.status} · template locked`
                }
              >
                {(isRaceTemplate ? RUN_TEMPLATES : swapTemplates).map((t) => (
                  <option key={t.id} value={t.id}>
                    {runTemplateName(t.name, unit)} ({t.type})
                  </option>
                ))}
              </Select>
              {isRaceTemplate ? (
                <span className="mt-1 block text-micro text-muted-foreground">
                  {goalDayName(profile?.raceGoal)} keeps its template.
                </span>
              ) : (
                run.isStartable && (
                  <span className="mt-1 block text-micro text-muted-foreground">
                    Changes this day only.
                  </span>
                )
              )}
            </label>

            {/* Action block (Mark complete + Skip + same-date hint).
                  Two entry conditions, each with !isCompleted:
                    - Planned (existing B3d): isStartable → full
                      block, Mark + Skip + optional hint
                    - Skipped + same-date extra (Q5 P86 / B3h): the
                      hint + Mark complete surface; Skip is hidden
                      (already skipped). markManualComplete handles
                      the two-step `skipped → planned → manualComps`
                      transition internally per Q2 P20.
                  The skipped+extra entry is race-day-suppressed in
                  the gate itself (race-day completion is strictly
                  real-saved-run-only — Q1 P4 / Q2 P21 inheritance).
                  The planned race-day case is unchanged from B3d
                  (a unified Q2 P21 race-day suppression rule across
                  the planned Mark complete path lands separately). */}
            {!run.isCompleted &&
              (run.isStartable ||
                (run.status === "skipped" &&
                  hasSameDateExtra &&
                  !isRaceTemplate)) && (
                <div className="space-y-2">
                  {hasSameDateExtra && !isRaceTemplate && (
                    <p
                      role="status"
                      className="text-xs text-muted-foreground bg-muted/40 rounded-md px-2 py-1.5"
                    >
                      An extra run is logged for this date. Mark this{" "}
                      {run.status === "skipped" ? "skipped" : "planned"} slot as
                      done?
                    </p>
                  )}
                  {/* Q2 P21 (chunk B3j) — Mark complete suppressed
                      on race-day slots. Race-day completion is
                      strictly real-saved-run-only via Q1 P4
                      (templateId === "race" + ≥95% distance);
                      manual override would bypass the strict rule
                      and incorrectly trigger recovery entry.
                      Users on race day must log the run for real
                      (or wait for Strava sync) to complete the
                      slot. Skip stays available — see Q1 P7 (skip
                      is reversible). */}
                  {!isRaceTemplate && (
                    <>
                      <Button
                        variant="outline"
                        fullWidth
                        disabled={pending}
                        leftIcon={<Check className="size-4" />}
                        {...(markAsksRanAll
                          ? { "aria-expanded": askingRanAll }
                          : {})}
                        onClick={() => {
                          if (markAsksRanAll) {
                            setAskingRanAll((asking) => !asking);
                            return;
                          }
                          void act(async () => {
                            if (!run.runDay?.id) return;
                            // Eng2 call 2: the pairing the person chose, or a mark.
                            await (pairWith
                              ? markManualComplete(run.runDay.id, {
                                  savedRunId: pairWith.id,
                                })
                              : markManualComplete(run.runDay.id));
                          });
                        }}
                      >
                        {pairWith?.date
                          ? `Count ${formatWeekday(parseLocalDate(pairWith.date))}’s run for this`
                          : "Mark as done"}
                      </Button>
                      {/* The run-walk ladder counts a mark by its answer
                          (`countsForLadder`), so each answer is the mark. */}
                      {markAsksRanAll && (
                        <Collapse open={askingRanAll}>
                          {() => (
                            <div
                              role="group"
                              aria-label={RAN_ALL_QUESTION}
                              className="space-y-2 py-1"
                            >
                              <p className="text-sm font-semibold text-foreground">
                                {RAN_ALL_QUESTION}
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {RAN_ALL_OPTIONS.map((option) => (
                                  <Button
                                    key={option.value}
                                    variant="secondary"
                                    className="max-w-full flex-1 whitespace-nowrap"
                                    disabled={pending}
                                    onClick={() =>
                                      void act(async () => {
                                        if (!run.runDay?.id) return;
                                        await markManualComplete(
                                          run.runDay.id,
                                          { ranAll: option.value }
                                        );
                                      })
                                    }
                                  >
                                    {option.label}
                                  </Button>
                                ))}
                              </div>
                            </div>
                          )}
                        </Collapse>
                      )}
                    </>
                  )}
                  {/* Skip — only on planned slots. A skipped slot
                    surfaced for the P86 reconciliation path
                    shouldn't offer "skip" again.

                    Race-day variant (Run8 PR1d): templateId === "race"
                    swaps the single Skip button for two race-aware
                    options — DNF (started but didn't finish) and
                    DNS (didn't start). Both call skipRunDay with
                    the same underlying transition (the runDay
                    state machine doesn't distinguish the two);
                    the split is purely UX so race-day language
                    matches the reality the user is recording. A
                    real "Finished" path is deliberately absent —
                    race-day completion is strictly real-saved-
                    run-only (Q1 P4 / Q2 P21); logging the run via
                    Start run is the only valid completion path. */}
                  {run.isStartable && isRaceTemplate && (
                    <>
                      <Button
                        variant="destructive-tinted"
                        fullWidth
                        disabled={pending}
                        onClick={() =>
                          void act(() =>
                            skipRunDay(run.runDay!.id ?? run.runDay!.dayIndex)
                          )
                        }
                      >
                        DNF: started but didn’t finish
                      </Button>
                      <Button
                        variant="destructive-tinted"
                        fullWidth
                        disabled={pending}
                        onClick={() =>
                          void act(() =>
                            skipRunDay(run.runDay!.id ?? run.runDay!.dayIndex)
                          )
                        }
                      >
                        DNS: didn’t start
                      </Button>
                    </>
                  )}
                  {run.isStartable && !isRaceTemplate && (
                    <Button
                      variant="destructive-tinted"
                      fullWidth
                      disabled={pending}
                      onClick={() =>
                        void act(() =>
                          skipRunDay(run.runDay!.id ?? run.runDay!.dayIndex)
                        )
                      }
                    >
                      Skip this run
                    </Button>
                  )}

                  {/* RUN-RESCHEDULE-01: move this planned run to another
                      day in the same week. Reveals a 7-day picker;
                      unavailable days (past / occupied / race / after the
                      race) are disabled, days with a coaching trade-off
                      (hard run onto a lift day / beside another hard run)
                      are flagged but still selectable. */}
                  {run.isStartable &&
                    !isRaceTemplate &&
                    run.runDay &&
                    !carried && (
                      <>
                        <Button
                          variant="outline"
                          fullWidth
                          disabled={pending}
                          onClick={() => setShowMovePicker((v) => !v)}
                          aria-expanded={showMovePicker}
                          leftIcon={<CalendarDays className="size-4" />}
                        >
                          Move to another day
                        </Button>
                        <Collapse open={showMovePicker}>
                          {() => (
                            <div className="space-y-2 pt-1">
                              {tomorrow && (
                                <div className="space-y-1">
                                  <Button
                                    variant="secondary"
                                    fullWidth
                                    disabled={pending}
                                    onClick={() =>
                                      void act(() =>
                                        carryRunToMonday(tomorrow.run.id!)
                                      )
                                    }
                                  >
                                    Tomorrow
                                  </Button>
                                  {(mondayType === "run" ||
                                    mondayType === "both") && (
                                    <p className="text-xs text-muted-foreground">
                                      Monday’s own run comes out, and next
                                      week’s other runs are lighter.
                                    </p>
                                  )}
                                  {mondayLift && (
                                    <p className="text-xs text-muted-foreground">
                                      {mondayLift}
                                    </p>
                                  )}
                                </div>
                              )}
                              {moveOptions.some(
                                (opt) => opt.available && !swapsPlannedRun(opt)
                              ) && (
                                <div
                                  className="grid grid-cols-7 gap-1.5"
                                  role="group"
                                  aria-label="Move to which day"
                                >
                                  {moveOptions.map((opt) => {
                                    // A swap is offered below, in words.
                                    const free =
                                      opt.available && !swapsPlannedRun(opt);
                                    const label = [
                                      "Sun",
                                      "Mon",
                                      "Tue",
                                      "Wed",
                                      "Thu",
                                      "Fri",
                                      "Sat",
                                    ][opt.dayIndex].slice(0, 1);
                                    return (
                                      <button
                                        key={opt.dayIndex}
                                        type="button"
                                        disabled={!free || pending}
                                        aria-label={`${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][opt.dayIndex]}${!free ? ", unavailable" : opt.warning ? ", has a trade-off" : ""}`}
                                        onClick={() =>
                                          void act(() =>
                                            moveRunDay(
                                              run.runDay!.id ??
                                                run.runDay!.dayIndex,
                                              opt.dayIndex
                                            )
                                          )
                                        }
                                        className={cn(
                                          "min-h-[44px] rounded-lg text-xs font-bold flex flex-col items-center justify-center gap-0.5 transition-transform",
                                          free
                                            ? "bg-card border border-transparent surface-flat dark:border-border dark:bg-background active:scale-[0.95]"
                                            : "bg-muted/40 text-muted-foreground cursor-not-allowed"
                                        )}
                                        style={
                                          free && opt.warning
                                            ? {
                                                borderColor:
                                                  "hsl(var(--warning))",
                                              }
                                            : undefined
                                        }
                                      >
                                        <span>{label}</span>
                                        {free && opt.warning && (
                                          <TriangleAlert className="size-3 text-warning" />
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              {swaps.map((opt) => (
                                <div key={opt.dayIndex} className="space-y-1">
                                  <Button
                                    variant="secondary"
                                    fullWidth
                                    disabled={pending}
                                    leftIcon={
                                      <ArrowLeftRight className="size-4" />
                                    }
                                    onClick={() =>
                                      void act(() =>
                                        moveRunDay(
                                          run.runDay!.id ??
                                            run.runDay!.dayIndex,
                                          opt.dayIndex
                                        )
                                      )
                                    }
                                  >
                                    Swap with{" "}
                                    {formatWeekday(parseLocalDate(opt.date))}’s{" "}
                                    {runCalled(opt.swapWith!)}
                                  </Button>
                                  {opt.warning && (
                                    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                                      <TriangleAlert
                                        className="mt-0.5 size-3 shrink-0 text-warning-strong"
                                        aria-hidden="true"
                                      />
                                      {SWAP_WARNING[opt.warning]}
                                    </p>
                                  )}
                                </div>
                              ))}
                              {!tomorrow &&
                                !moveOptions.some((opt) => opt.available) && (
                                  <p className="text-sm text-muted-foreground">
                                    No day left this week can take it.
                                  </p>
                                )}
                            </div>
                          )}
                        </Collapse>
                      </>
                    )}
                  {run.isStartable && carried && run.runDay?.id && (
                    <div className="space-y-1">
                      <Button
                        variant="outline"
                        fullWidth
                        disabled={pending}
                        leftIcon={<RotateCcw className="size-4" />}
                        onClick={() =>
                          void act(() => undoCarriedRun(run.runDay!.id!))
                        }
                      >
                        {carried.inPlaceOf
                          ? `Put Monday’s ${runCalled(carried.inPlaceOf)} back`
                          : "Take it off Monday"}
                      </Button>
                      <p className="text-xs text-muted-foreground">
                        This is Sunday’s long run. It can only be done on
                        Monday.
                      </p>
                    </div>
                  )}
                </div>
              )}

            {/* SESSION-RESTORE-01: a skip (or race no-show) is a
                reversible decision — restore the slot to planned so
                the user isn't dead-ended. Pure status reversal, not a
                completion. Shown on exactly the terminal-but-reversible
                states; completed_* slots stay locked. */}
            {(run.status === "skipped" || run.status === "race_no_show") && (
              <Button
                variant="outline"
                fullWidth
                disabled={pending}
                leftIcon={<RotateCcw className="size-4" />}
                onClick={() =>
                  void act(() =>
                    restoreRunDay(run.runDay!.id ?? run.runDay!.dayIndex)
                  )
                }
              >
                Restore to plan
              </Button>
            )}
          </>
        </section>
      )}

      {/* Lift section — day-scope only (hidden on the Run tab; see `scope`). */}
      {showLift && lift.workout && lift.index !== null && (
        <section
          aria-label="Lift actions"
          className={cardClasses({
            size: "hero",
            tone: "flat",
            className: "space-y-4",
          })}
        >
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <LiftIcon
                  className="size-4 text-lifting shrink-0"
                  aria-hidden="true"
                />
                <SectionLabel>Lift</SectionLabel>
              </div>
              <p className="text-h3 font-bold text-foreground text-balance mt-0.5">
                {liftDayNameIn(
                  (programState?.workouts ?? []).map((w) => w.dayName),
                  lift.index,
                  lift.workout.dayName
                ) || "Lift"}
              </p>
              <LiftPurpose
                programme={programState}
                day={lift.workout}
                date={dateKey}
                experience={profile?.experience}
              />
            </div>
            <div className="shrink-0 pt-1">
              {lift.status === "completed" && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
                  <Check
                    className="size-3.5 text-success-strong"
                    aria-hidden="true"
                  />
                  Completed
                </span>
              )}
              {lift.status === "skipped" && (
                <span className="text-xs font-medium text-muted-foreground">
                  Skipped
                </span>
              )}
            </div>
          </div>

          {lift.isStartable && (
            <Button
              variant="destructive-tinted"
              fullWidth
              disabled={pending}
              onClick={() => void act(() => skipWorkoutDay(lift.index!))}
            >
              Skip this lift
            </Button>
          )}

          {/* SESSION-RESTORE-01: reverse a skipped lift back to
              plannable. Only on a genuinely skipped (non-completed)
              day; the writer no-ops otherwise. */}
          {lift.status === "skipped" && lift.index !== null && (
            <Button
              variant="outline"
              fullWidth
              disabled={pending}
              leftIcon={<RotateCcw className="size-4" />}
              onClick={() => void act(() => restoreWorkoutDay(lift.index!))}
            >
              Restore to plan
            </Button>
          )}
        </section>
      )}
    </>
  );
}
