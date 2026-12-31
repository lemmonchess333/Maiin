import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { goalDayName } from "@/lib/raceGoalEntry";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { CalendarCog, CalendarRange, Check, ChevronRight } from "lucide-react";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { BackButton } from "@/components/ui/BackButton";
import PageShell from "@/components/ui/PageShell";
import { SettingsRow } from "@/components/settings/SettingsList";
import { Button } from "@/components/ui/Button";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import SectionHeading from "@/components/ui/SectionHeading";
import MetaLine from "@/components/ui/MetaLine";
import { Held, ProgramSkeleton } from "@/components/LoadingSkeleton";
import ProgramOfflineBanner from "@/components/program/ProgramOfflineBanner";
import SessionCommandCard from "@/components/program/SessionCommandCard";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import ScheduleLayoutSheet from "@/components/program/ScheduleLayoutSheet";
import InProgressStrip from "@/components/session/InProgressStrip";
import { canUndoMove, type UndoRunMove } from "@/lib/runMoveUndo";
import MoveRunSheet from "@/components/program/plan/MoveRunSheet";
import RunPauseBanner from "@/components/program/RunPauseBanner";
import LadderWeeksAhead from "@/components/program/LadderWeeksAhead";
import { ladderAhead } from "@/features/program/ladderAhead";
import {
  ADJUST_WEEK_PATH,
  AHEAD_WHILE_PAUSED,
  liftsWait,
} from "@/lib/runPause";
import WeekResetCard, {
  type WeekResetOutcome,
} from "@/components/program/plan/WeekResetCard";
import { formArtCutoutUrl, sessionLeadArt } from "@/lib/formArtCutouts";
import type { RunTemplate } from "@/lib/workoutTemplates";
import { runPoseFor, runPoseUrl } from "@/lib/runPoses";
import { haptic } from "@/lib/haptic";
import { blockOfferBlockedByRace } from "@/features/program/blockOfferGate";
import { useAuth } from "@/lib/auth";
import { useProgram } from "@/features/program/useProgram";
import { useSavedSessions } from "@/hooks/useSavedSessions";
import { SAVED_WORKOUTS, type WorkoutWindow } from "@/lib/savedWorkouts";
import { goalLabel } from "@/features/program/programLabels";
import TrainingBlockCard from "@/components/program/TrainingBlockCard";
import { useClaimMapForProgram } from "@/hooks/useClaimMapForProgram";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useSessionsInFlight } from "@/hooks/useSessionsInFlight";
import {
  buildTrainingPlanWorkspace,
  weekCountLabel,
} from "@/lib/trainingPlanWorkspace";
import { buildWeekRhythm } from "@/lib/hybridTrainingPath";
import { dataColour } from "@/lib/theme";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import {
  formatDayMonth,
  formatShortWeekday,
  formatShortWeekdayDayMonth,
  formatWeekday,
} from "@/utils/formatters";
import PlanShapeChart from "@/components/program/PlanShapeChart";
import { planShapeCount } from "@/components/program/planShapeView";
import { usePlanShape } from "@/features/program/usePlanShape";
import { lighterWeeksLine, liftRulesContext } from "@/lib/liftRules";
import { lighterWeeksScheduled } from "@/features/program/weekPrescription";
import { raceDistanceLabel } from "@/lib/runProgrammeViewModel";
import { cn } from "@/lib/utils";
import { useMondayLiftLine } from "@/features/program/useMondayLiftLine";
import { sessionDayContext } from "@/features/program/sessionDay";
import {
  isLiftSessionOpen,
  liftSessionVersion,
  subscribeLiftSession,
} from "@/features/program/openLiftSession";
import {
  hasPendingProgrammeCompletion,
  queuedWritesVersion,
  subscribeQueuedWrites,
} from "@/lib/offlineQueue";
import {
  emptyWorkoutInProgress,
  liftInProgress,
  resumableWorkout,
  routineInProgress,
  runInProgress,
  storedRunName,
} from "@/lib/sessionsInFlight";
import { isRunDayComplete } from "@/lib/scheduledRunCompletion";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import type { ProgramOutcome } from "@/features/program/programOutcome";
import {
  subscribeCommandOutbox,
  commandOutboxVersion,
  outboxLength,
  lastCommandSettlement,
} from "@/features/program/commandOutbox";
import { buttonClasses } from "@/components/ui/buttonClasses";
import { track as trackLifecycle } from "@/lib/lifecycleAnalytics";
import type { PlanFeel } from "@/lib/momentumCheckin";

/** Said in the header's line while the plan is read from the server. */
const CHECKING_PLAN = "Checking the latest plan…";

function returnPath(value: unknown): string {
  return typeof value === "string" &&
    (/^\/program(?:[?#]|$)/.test(value) || value === "/review")
    ? value
    : "/program";
}

export default function TrainingPlan() {
  const { profile, user, updateProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const resetMode = new URLSearchParams(location.search).get("reset") === "1";
  const backTo = returnPath(
    (location.state as { returnTo?: unknown } | null)?.returnTo
  );
  const enteredFeel = (location.state as { resetFeel?: unknown } | null)
    ?.resetFeel;
  const resetFeel: PlanFeel | undefined =
    enteredFeel === "a_bit_much" || enteredFeel === "too_light"
      ? enteredFeel
      : undefined;
  const {
    programState,
    loading,
    readiness,
    refreshProgram,
    moveRunDay,
    carryRunToMonday,
    refreshRunSchedule,
    regenerateProgram,
    recentLayoff,
    recentRuns,
    startTrainingBlock,
    adoptLegacyTrainingBlock,
    releaseTrainingBlock,
    keepTrainingBlockFocus,
  } = useProgram();
  const todayKey = useLocalDateKey();
  const mondayLift = useMondayLiftLine(programState, profile, todayKey);
  const pause = programState?.runPlan?.pause;
  // D2: with an illness the lifts wait, so the next one is named, not offered.
  const waits = liftsWait(pause);
  const ladder = ladderAhead(pause, profile?.raceGoal?.targetDate, todayKey);
  // The plan's weeks (owner, 29 November 2026), as Train's strip draws
  // them: laid out at once, their figures once the page has painted.
  const planShapeView = usePlanShape({
    profile,
    programState,
    recentLayoff,
    recentRuns,
    today: todayKey,
  });
  const workoutWindow = useMemo<WorkoutWindow>(
    () => ({ since: localWeekKey(parseLocalDate(todayKey)) }),
    [todayKey]
  );
  const {
    items: workouts,
    loading: workoutsLoading,
    failed: workoutsFailed,
    refresh: refreshWorkouts,
  } = useSavedSessions(SAVED_WORKOUTS, user?.uid, workoutWindow);
  const claims = useClaimMapForProgram(programState, todayKey);
  const inFlight = useSessionsInFlight(user?.uid);
  useSyncExternalStore(
    subscribeLiftSession,
    liftSessionVersion,
    liftSessionVersion
  );
  useSyncExternalStore(
    subscribeQueuedWrites,
    queuedWritesVersion,
    queuedWritesVersion
  );
  const [move, setMove] = useState<{ id?: string } | null>(null);
  const [layout, setLayout] = useState(false);
  const [blockSheet, setBlockSheet] = useState<"create" | "detail" | null>(
    null
  );
  const [resetResult, setResetResult] = useState<
    (WeekResetOutcome & { uid: string }) | null
  >(null);
  const resetViewed = useRef<string | null>(null);
  useEffect(() => {
    if (!resetMode || !user?.uid || loading) return;
    const key = `${user.uid}:${location.key}`;
    if (resetViewed.current === key) return;
    resetViewed.current = key;
    trackLifecycle("week_reset_viewed");
  }, [resetMode, user?.uid, loading, location.key]);
  const [notice, setNotice] = useState<{
    text: string;
    queued: boolean;
    undo?: UndoRunMove | null;
    uid: string;
  } | null>(null);
  const outboxVersion = useSyncExternalStore(
    subscribeCommandOutbox,
    commandOutboxVersion,
    commandOutboxVersion
  );
  const visibleNotice = notice?.uid === user?.uid ? notice : null;
  const waitingToSync = !!visibleNotice?.queued && outboxLength(user?.uid) > 0;
  const [refreshFailed, setRefreshFailed] = useState(false);
  useEffect(() => {
    if (visibleNotice?.queued && !waitingToSync) {
      void refreshProgram().catch(() => setRefreshFailed(true));
    }
  }, [outboxVersion, visibleNotice, waitingToSync, refreshProgram]);
  const settledMove = user?.uid ? lastCommandSettlement(user.uid) : null;
  const model = useMemo(
    () =>
      buildTrainingPlanWorkspace({
        todayKey,
        profile,
        programState,
        workouts,
        runs: claims.runs,
        claimMap: claims.claimMap,
      }),
    [todayKey, profile, programState, workouts, claims.runs, claims.claimMap]
  );
  const spacing = useMemo(
    () => buildWeekRhythm(model.days).spacingInsight,
    [model.days]
  );
  const unfinished = resumableWorkout(
    inFlight.drafts,
    programState,
    sessionDayContext(programState, profile),
    inFlight.routines
  );
  const workoutStrip =
    unfinished?.kind === "programme"
      ? liftInProgress(
          unfinished,
          programState?.workouts[unfinished.dayIndex]?.dayName ?? "Workout"
        )
      : unfinished?.kind === "routine"
        ? routineInProgress(unfinished)
        : unfinished?.kind === "empty"
          ? emptyWorkoutInProgress(unfinished)
          : null;
  const runStrip = inFlight.run
    ? runInProgress(
        inFlight.run,
        storedRunName(
          inFlight.run.config,
          null,
          resolveDistanceUnit(profile?.preferredDistanceUnit)
        )
      )
    : null;
  const pendingFinish = !!user?.uid && hasPendingProgrammeCompletion(user.uid);
  const sessionBusy =
    isLiftSessionOpen() || pendingFinish || !!workoutStrip || !!runStrip;
  const oldWeek =
    !!programState?.liftWeekKey && programState.liftWeekKey < model.weekKey;
  const evidencePending = claims.loading || workoutsLoading;
  const evidenceFailed = claims.failed || workoutsFailed;
  const historyUnknown =
    evidencePending && workouts.length === 0 && claims.runs.length === 0;
  /** The week's rows are the plan's alone so far, drawn as placeholders. */
  const rowsHeld = historyUnknown;
  const canEdit =
    !evidencePending &&
    !evidenceFailed &&
    claims.evidenceReady &&
    !oldWeek &&
    readiness === "ready";
  /* Nothing that stays in the way of an edit: what is still missing is a
     read that has not answered yet. */
  const moveCanSettle = !evidenceFailed && !oldWeek && readiness !== "failed";
  const canResetLayout = canEdit && !sessionBusy && !!profile;
  const visibleResetResult =
    resetResult?.uid === user?.uid ? resetResult : null;
  const activeRunId = inFlight.run?.config.planMetadata?.scheduledRunId;
  const eligibleRuns = model.days
    .flatMap((day) => day.activities)
    .filter(
      (item) =>
        item.canMove &&
        (!runStrip || (!!activeRunId && item.runDay?.id !== activeRunId))
    )
    .flatMap((item) => (item.runDay ? [item.runDay] : []));
  const doneRunIds = new Set(
    [...claims.claimMap.keys()].filter((id) =>
      isRunDayComplete(id, claims.claimMap)
    )
  );
  const firstDate = model.days[0]?.dateKey ?? model.weekKey;
  const lastDate = model.days[6]?.dateKey ?? firstDate;

  function assertLayoutIdle() {
    if (
      readiness !== "ready" ||
      (resetMode && !canResetLayout) ||
      sessionBusy ||
      isLiftSessionOpen() ||
      (!!user?.uid && hasPendingProgrammeCompletion(user.uid))
    ) {
      throw new Error(
        "Finish or resolve your current session before changing the usual week."
      );
    }
  }
  const undoingRef = useRef(false);
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState("");
  const snapshot = {
    todayKey,
    runs: programState?.runDays ?? [],
    logged: claims.runs,
    layout: profile?.weekSchedule ?? [],
    doneIds: doneRunIds,
  };
  const receipt = visibleNotice?.undo;
  const undoAllowed =
    receipt &&
    canEdit &&
    eligibleRuns.some((r) => r.id === receipt.id) &&
    canUndoMove(receipt, snapshot);

  async function undoMove() {
    if (!receipt || !undoAllowed || undoingRef.current) return;
    undoingRef.current = true;
    setUndoing(true);
    setUndoError("");
    try {
      const result = await moveRunDay(
        receipt.id,
        receipt.day,
        receipt.expected
      );
      if (result.status === "applied" || result.status === "queued") {
        handleResult(result, "Run moved back to its previous day");
      } else {
        setUndoError(
          (result.status === "declined" && result.reason) ||
            "Couldn’t move the run back. Check your week and try again."
        );
      }
    } catch {
      setUndoError("Couldn’t move the run back. Try again.");
    } finally {
      undoingRef.current = false;
      setUndoing(false);
    }
  }

  function handleResult(
    outcome: ProgramOutcome,
    text: string,
    undo?: UndoRunMove | null
  ) {
    if (outcome.status === "applied" || outcome.status === "queued") {
      setUndoError("");
      setNotice({
        text,
        undo,
        queued: outcome.status === "queued",
        uid: user?.uid ?? "",
      });
      if (resetMode && user?.uid) {
        setResetResult({
          kind: "run",
          status: outcome.status,
          text,
          uid: user.uid,
        });
        trackLifecycle("week_reset_completed", {
          weekResetAction: "run_move",
          weekResetOutcome: outcome.status,
        });
      }
    }
  }

  if (loading) return <ProgramSkeleton />;
  const nextArt = model.nextLift
    ? sessionLeadArt(model.nextLift.exercises)
    : null;
  const weekLine = programState
    ? `${programState.workouts.length ? `Lift week ${programState.weekNumber} · ` : ""}${goalLabel(programState.primaryGoal ?? profile?.primaryGoal ?? "general")}`
    : "Your training week";
  return (
    <PageShell
      title="Your plan"
      actions={
        <Link
          to="/history/sessions"
          state={{
            returnTo: `${location.pathname}${location.search}`,
            // The review or reset this page was opened for, so Back from
            // history returns to it rather than to a fresh plan.
            returnState: location.state,
          }}
          className={buttonClasses({ variant: "ghost" })}
        >
          History
        </Link>
      }
      eyebrow={
        <BackButton
          to={backTo}
          label={backTo === "/review" ? "Review" : "Train"}
          quiet
        />
      }
      /* While the plan is checked, the header's line says so. The words
         were a row of their own above the page, which closed up when the
         check ended and moved everything under it by 36 px. Each line is
         laid in the other's place, so the header is one height through
         the swap at any text size. */
      subtitle={
        readiness === "pending" ? (
          <span role="status">{CHECKING_PLAN}</span>
        ) : (
          weekLine
        )
      }
      subtitleAlternates={[readiness === "pending" ? weekLine : CHECKING_PLAN]}
      banner={<ProgramOfflineBanner />}
    >
      {visibleNotice && (
        <Banner
          variant="neutral"
          description={
            waitingToSync
              ? `${visibleNotice.text}. This change will be confirmed when you reconnect.`
              : visibleNotice.queued
                ? (settledMove?.kind === "moveRunDay" ||
                    settledMove?.kind === "carryRunToMonday") &&
                  settledMove.result === "declined"
                  ? "A pending run change could not be applied. Review the current week."
                  : "Pending changes checked. Review the updated week."
                : `${visibleNotice.text}.`
          }
          action={
            receipt && (
              <div>
                {(undoAllowed || undoing) && (
                  <Button
                    variant="ghost"
                    loading={undoing}
                    onClick={() => void undoMove()}
                  >
                    Undo
                  </Button>
                )}
                {undoError && <span role="alert">{undoError}</span>}
              </div>
            )
          }
          onDismiss={undoing ? undefined : () => setNotice(null)}
          dismissLabel="Dismiss plan update"
        />
      )}
      {refreshFailed && (
        <ErrorState
          title="Couldn’t refresh the latest plan"
          retry={{
            onClick: () => {
              void refreshProgram()
                .then(() => setRefreshFailed(false))
                .catch(() => setRefreshFailed(true));
            },
          }}
        />
      )}
      {readiness === "failed" && (
        <ErrorState
          title="Couldn’t load the latest plan"
          description="Your last saved week is shown below. Reload before making changes."
          retry={{ onClick: () => navigate(0) }}
        />
      )}
      {!programState ? (
        readiness === "failed" ? null : (
          <EmptyState
            headline="Your plan is getting ready"
            sub="Open Train to set up or reload your programme."
            action={{ label: "Open Train", href: backTo }}
          />
        )
      ) : (
        <>
          {oldWeek && (
            <Banner
              variant="neutral"
              description="Finish your open workout first."
            />
          )}
          {runStrip && (
            <InProgressStrip
              session={runStrip}
              onResume={() => navigate(runStrip.resumeTarget)}
            />
          )}
          {workoutStrip ? (
            <InProgressStrip
              session={workoutStrip}
              onResume={() => navigate(workoutStrip.resumeTarget)}
            />
          ) : model.nextLift && !runStrip && !pendingFinish && !oldWeek ? (
            <SessionCommandCard
              eyebrow="Next lift"
              title={model.nextLiftName ?? model.nextLift.dayName}
              // What follows wraps as a sentence: day names run long, and a
              // meta item never breaks.
              description={
                model.thenLifts.length
                  ? `Then ${model.thenLifts.join(" · ")}`
                  : undefined
              }
              meta={[`${model.nextLift.exercises.length} exercises`]}
              sport="lift"
              figure={
                nextArt ? (
                  <img
                    src={formArtCutoutUrl(nextArt.cutout)}
                    alt=""
                    draggable={false}
                    decoding="async"
                    className="exercise-drawing size-24 object-contain object-right @max-[19em]:size-20"
                  />
                ) : undefined
              }
              /* Drawn from the first paint and dimmed until the plan is
                 checked. Left out until then, it made the card 56 px
                 taller when it turned up and pushed the week down. */
              primaryActionLabel="Start workout"
              primaryActionDisabled={readiness !== "ready"}
              onPrimaryAction={
                waits
                  ? undefined
                  : () =>
                      navigate(
                        `/program?tab=lift&day=${model.nextLiftIndex}&start=1`
                      )
              }
            />
          ) : pendingFinish ? (
            <Banner
              variant="neutral"
              description="Your finished workout is waiting to sync. Your lifting order will update when it is confirmed."
            />
          ) : null}
          {pause && !resetMode && (
            <RunPauseBanner
              pause={pause}
              today={todayKey}
              description={ladder && <LadderWeeksAhead ahead={ladder} />}
              onAsk={() => navigate(ADJUST_WEEK_PATH)}
            />
          )}
          {planShapeView.outline && !ladder && !resetMode && (
            <section className="space-y-2">
              <SectionHeading>
                {planShapeCount(planShapeView.outline)}
              </SectionHeading>
              {planShapeView.outline.kind === "race" &&
                planShapeView.outline.distance &&
                profile?.raceGoal?.targetDate && (
                  <MetaLine
                    items={[
                      raceDistanceLabel(planShapeView.outline.distance),
                      formatShortWeekdayDayMonth(
                        parseLocalDate(profile.raceGoal.targetDate)
                      ),
                    ]}
                  />
                )}
              {programState.runPlan?.pause && !ladder && (
                <p className="text-sm text-muted-foreground">
                  {AHEAD_WHILE_PAUSED}
                </p>
              )}
              <Card tone="flat">
                <PlanShapeChart
                  outline={planShapeView.outline}
                  shape={planShapeView.shape}
                  unit={resolveDistanceUnit(profile?.preferredDistanceUnit)}
                  /* Only a plan that has lighter weeks says them, as in
                     setup: "schedules none" reads under the rules sheet's
                     own heading, which this card does not have. */
                  rule={
                    lighterWeeksScheduled(
                      profile?.experience,
                      programState.workouts.length
                    )
                      ? lighterWeeksLine(
                          liftRulesContext(programState, profile?.experience)
                        )
                      : null
                  }
                />
              </Card>
            </section>
          )}
          {evidenceFailed && (
            <ErrorState
              title="Some saved activities couldn’t load"
              description="The plan is still here. Reload activity before changing a run."
              retry={{
                onClick: () => {
                  claims.refresh();
                  refreshWorkouts();
                },
              }}
            />
          )}
          {resetMode && (
            <WeekResetCard
              feel={resetFeel}
              range={`${formatDayMonth(parseLocalDate(firstDate))} – ${formatDayMonth(parseLocalDate(lastDate))}`}
              liftDays={model.summary.lifts.planned ?? 0}
              plannedRuns={model.summary.runs.planned ?? 0}
              runPlan={
                profile?.runMode === "race_prep"
                  ? "race"
                  : programState.runDays?.length
                    ? "plan"
                    : "none"
              }
              expressTarget={
                canEdit &&
                !sessionBusy &&
                !waits &&
                model.nextLiftIndex !== null
                  ? `/program?day=${model.nextLiftIndex}&express=1`
                  : null
              }
              onOpen={navigate}
              canMoveRun={canEdit && eligibleRuns.length > 0}
              canEditLayout={canResetLayout}
              moveReason={
                !canEdit
                  ? "Wait for the latest plan and saved sessions before moving a run."
                  : "No uncompleted scheduled run can move this week."
              }
              layoutReason={
                sessionBusy
                  ? "Finish or resolve your current session first."
                  : "Wait for the latest plan and saved sessions before editing."
              }
              outcome={visibleResetResult}
              onMoveRun={() => {
                trackLifecycle("week_reset_choice", {
                  weekResetAction: "run_move",
                });
                setMove({});
              }}
              onEditLayout={() => {
                trackLifecycle("week_reset_choice", {
                  weekResetAction: "usual_layout",
                });
                setLayout(true);
              }}
              onGoToday={() => {
                if (!visibleResetResult) {
                  trackLifecycle("week_reset_choice", {
                    weekResetAction: "keep_plan",
                  });
                }
                navigate("/");
              }}
              onReviewWeek={() =>
                navigate("/program/plan", {
                  replace: true,
                  state: location.state,
                })
              }
            />
          )}
          <section className="space-y-2" aria-label="This week’s plan">
            <SectionHeading
              /* Drawn as soon as the plan has a run that can move, and
                 dimmed until the plan and the saved sessions are in. It
                 is 44 pt in a 25 pt heading row, so turning up with them
                 moved the week's list down 19 px. */
              action={
                eligibleRuns.length > 0 && moveCanSettle ? (
                  <Button
                    variant="ghost"
                    className="-mr-[16px] text-running-strong"
                    disabled={!canEdit}
                    onClick={() => setMove({})}
                  >
                    Move a run
                  </Button>
                ) : undefined
              }
            >
              {formatDayMonth(parseLocalDate(firstDate))} –{" "}
              {formatDayMonth(parseLocalDate(lastDate))}
            </SectionHeading>
            {/* The line height of the week's counts (`MetaLine`), which
                take this line's place, so the list under it stays put. */}
            {evidencePending || evidenceFailed ? (
              <p
                role="status"
                className="text-sm leading-snug text-muted-foreground"
              >
                {evidenceFailed
                  ? "Saved activities unavailable"
                  : "Loading saved activities…"}
              </p>
            ) : (
              <MetaLine
                items={[
                  weekCountLabel("Lifts", model.summary.lifts),
                  weekCountLabel("Runs", model.summary.runs),
                  `${model.summary.restDays} rest ${model.summary.restDays === 1 ? "day" : "days"}`,
                ].filter((item): item is string => item !== null)}
              />
            )}
            {/* The week is drawn once, in the list below. Only what the
                list cannot say for itself stands over it: two hard runs on
                neighbouring days. */}
            {!rowsHeld && spacing?.tone === "warn" && (
              <Banner variant="warning" description={spacing.text} />
            )}
            {/* Under 14em of card (large text on a phone) the day's date
                goes above its sessions rather than beside them: beside, the
                date column grows with the text and leaves a session's words
                too little room to fit. */}
            <Card
              padded={false}
              size="compact"
              tone="flat"
              className="overflow-hidden @container"
            >
              <ol>
                {model.days.map((day, idx) => {
                  const isLast = idx === model.days.length - 1;
                  const activeItems = day.activities.filter((a) => !a.notDone);
                  const hasLift = activeItems.some((a) => a.kind === "lift");
                  const hasRun = activeItems.some((a) => a.kind === "run");
                  const isDouble = !rowsHeld && hasLift && hasRun;
                  const allDone =
                    !rowsHeld &&
                    activeItems.length > 0 &&
                    activeItems.every((a) => a.completed);
                  const isRestNode =
                    rowsHeld || day.beforeStart || activeItems.length === 0;
                  const doubleNodeStyle =
                    !isRestNode && isDouble
                      ? {
                          backgroundImage: `conic-gradient(${dataColour("lifting")} 0deg 180deg, ${dataColour("running")} 180deg 360deg)`,
                        }
                      : undefined;

                  return (
                    <li
                      key={day.dateKey}
                      /* The line between two days starts at their words, so
                         it does not cut the rail that joins them. */
                      className={cn(
                        "row-divider flex gap-2.5 px-3 py-2.5 [--row-start:5.5rem] @max-[14em]:flex-col @max-[14em]:gap-1 @max-[14em]:[--row-start:0.75rem]",
                        day.isToday && "bg-muted"
                      )}
                      aria-current={day.isToday ? "date" : undefined}
                    >
                      <div className="w-10 shrink-0 text-center @max-[14em]:flex @max-[14em]:w-auto @max-[14em]:items-baseline @max-[14em]:gap-2 @max-[14em]:text-left">
                        <p className="text-xs text-muted-foreground">
                          {formatShortWeekday(parseLocalDate(day.dateKey))}
                        </p>
                        {/* A day before the plan began is its date alone,
                            in the grey of a day with nothing to say. */}
                        <p
                          className={cn(
                            "text-base font-semibold font-mono tabular-nums",
                            day.beforeStart &&
                              day.isEmpty &&
                              "text-muted-foreground"
                          )}
                        >
                          {parseLocalDate(day.dateKey).getDate()}
                        </p>
                        {day.isToday && (
                          <p className="text-micro font-semibold text-foreground">
                            Today
                          </p>
                        )}
                      </div>

                      {/* Connected vertical path rail with sport-coded day node */}
                      <div
                        aria-hidden="true"
                        className="flex w-4 shrink-0 flex-col items-center pt-1 @max-[14em]:hidden"
                      >
                        {isRestNode ? (
                          <span className="mt-1 size-2 rounded-full bg-muted-foreground/30" />
                        ) : isDouble ? (
                          <span
                            className="flex size-4 items-center justify-center rounded-full p-[2px]"
                            style={doubleNodeStyle}
                          >
                            <span
                              className={cn(
                                "flex size-full items-center justify-center rounded-full",
                                allDone
                                  ? "bg-transparent text-white"
                                  : "bg-card"
                              )}
                            >
                              {allDone && (
                                <Check className="size-2.5 stroke-[3]" />
                              )}
                            </span>
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "flex size-4 items-center justify-center rounded-full border-2",
                              hasRun ? "border-running" : "border-lifting",
                              allDone
                                ? hasRun
                                  ? "bg-running text-white"
                                  : "bg-lifting text-white"
                                : "bg-card"
                            )}
                          >
                            {allDone ? (
                              <Check className="size-2.5 stroke-[3]" />
                            ) : day.isToday ? (
                              <span
                                className={cn(
                                  "size-1.5 rounded-full",
                                  hasRun ? "bg-running" : "bg-lifting"
                                )}
                              />
                            ) : null}
                          </span>
                        )}
                        {!isLast && (
                          <span className="mt-1 w-0.5 flex-1 min-h-4 rounded-full bg-border" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-2">
                        {isDouble && (
                          <p className="text-micro font-semibold text-muted-foreground">
                            Double day
                          </p>
                        )}
                        {/* Until a saved session has been read, a day draws
                            the rows the plan gives it with their words unseen
                            (`rowsHeld`): the same markup, so each day is the
                            height it will be. Every day said "Loading
                            activities" over a second line, taller than a rest
                            day and shorter than a day with two sessions, and
                            the list moved as the sessions arrived. */}
                        {day.activities.map((activity) => {
                          /* A session left undone is drawn quietly: the
                               grey of the words beside it, no sport colour and
                               no bold, and no word but on the most recent
                               (owner, 28 November 2026). */
                          const quiet = !!activity.notDone;
                          /* The one undone session that keeps its offer:
                               the most recent run, when it can still move
                               this week (the Move a run sheet, opened on it).
                               Its Move stands where the chevron was. */
                          const moveOffer =
                            !rowsHeld &&
                            activity.latestNotDone &&
                            canEdit &&
                            !!activity.runDay?.id &&
                            eligibleRuns.some(
                              (run) => run.id === activity.runDay?.id
                            );
                          const content = (
                            <>
                              {/* A lift is its main exercise's drawing,
                                  as in Train's list, so push, pull and
                                  legs are told apart before their names
                                  are read, and a run is the runner. */}
                              <span
                                className={cn(
                                  "flex size-12 shrink-0 items-center justify-center @max-[14em]:hidden",
                                  rowsHeld && "invisible",
                                  quiet
                                    ? "text-muted-foreground"
                                    : activity.kind === "run"
                                      ? "text-running-strong"
                                      : "text-lifting-strong"
                                )}
                              >
                                {activity.kind === "run" ? (
                                  <img
                                    src={runPoseUrl(
                                      runPoseFor(
                                        activity.runDay?.type as
                                          RunTemplate["type"] | undefined
                                      )
                                    )}
                                    alt=""
                                    draggable={false}
                                    decoding="async"
                                    className="exercise-drawing size-12 object-contain"
                                  />
                                ) : activity.leadExercise ? (
                                  <ExerciseThumb
                                    exerciseId={activity.leadExercise}
                                  />
                                ) : (
                                  <LiftIcon
                                    className="size-6"
                                    aria-hidden="true"
                                  />
                                )}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span
                                  className={cn(
                                    "block text-base",
                                    quiet
                                      ? "font-medium text-muted-foreground"
                                      : "font-bold"
                                  )}
                                >
                                  <Held on={rowsHeld}>{activity.title}</Held>
                                </span>
                                {activity.meta && (
                                  <span className="block text-xs text-muted-foreground">
                                    <Held on={rowsHeld}>{activity.meta}</Held>
                                  </span>
                                )}
                              </span>
                              {/* The rail ticks a done day. Where large
                                  text hides the rail, the row does. */}
                              {activity.completed && (
                                <Check
                                  className={cn(
                                    "hidden size-[16px] shrink-0 text-muted-foreground @max-[14em]:block",
                                    rowsHeld && "invisible"
                                  )}
                                  aria-hidden="true"
                                />
                              )}
                              {moveOffer ? null : (
                                <ChevronRight
                                  className={cn(
                                    "size-[16px] shrink-0 text-muted-foreground",
                                    rowsHeld && "invisible"
                                  )}
                                  aria-hidden="true"
                                />
                              )}
                            </>
                          );
                          const label = [
                            activity.title,
                            activity.meta || (quiet ? "not done" : null),
                            activity.completed &&
                            !/completed|done/i.test(activity.meta)
                              ? "done"
                              : null,
                            formatWeekday(parseLocalDate(day.dateKey)),
                          ]
                            .filter(Boolean)
                            .join(", ");
                          /* Flat on the day's own row: each session was a
                             bordered card in the week's card (§7: no
                             nested cards). */
                          const rowSurface =
                            "flex min-h-[48px] min-w-0 flex-1 items-center gap-[10px] rounded-xl";
                          // A held row opens nothing: it may not be the
                          // session the day turns out to have.
                          const row =
                            activity.href && !rowsHeld ? (
                              <Link
                                key={activity.id}
                                to={activity.href}
                                data-plan-session=""
                                className={cn(
                                  rowSurface,
                                  "transition-colors active:bg-muted/60 focus-visible:outline-2 focus-visible:outline-primary"
                                )}
                                aria-label={label}
                              >
                                {content}
                              </Link>
                            ) : (
                              <div
                                key={activity.id}
                                data-plan-session=""
                                className={rowSurface}
                                aria-hidden={rowsHeld || undefined}
                              >
                                {content}
                              </div>
                            );
                          return moveOffer ? (
                            <div
                              key={activity.id}
                              className="flex items-start gap-1"
                            >
                              {row}
                              <Button
                                variant="ghost"
                                className="-mr-[12px] shrink-0 text-running-strong"
                                onClick={() =>
                                  setMove({ id: activity.runDay?.id })
                                }
                                aria-label={`Move ${activity.title}`}
                              >
                                Move
                              </Button>
                            </div>
                          ) : (
                            row
                          );
                        })}
                        {/* A day before the plan began says nothing: it held
                            no plan to keep or to miss. A rest day's words wait
                            for the saved sessions, which can put one on it,
                            and hold their place until then. */}
                        {day.isEmpty && !day.beforeStart && (
                          <div
                            data-plan-rest=""
                            className="flex min-h-[48px] flex-col justify-center"
                          >
                            <p className="text-base font-medium text-muted-foreground">
                              {evidenceFailed ? (
                                "Activity unavailable"
                              ) : (
                                <Held on={evidencePending}>
                                  {day.restsForRace
                                    ? "Rest before your race"
                                    : "Rest day"}
                                </Held>
                              )}
                            </p>
                            {evidenceFailed && (
                              <p className="text-xs text-muted-foreground">
                                Saved sessions are still arriving or need a
                                reload
                              </p>
                            )}
                            {/* Today's rest day can still take a session:
                                an empty workout or a free run. The line is
                                laid out while the sessions are read, unseen
                                and out of reach, so today's row does not grow
                                by it when they arrive. */}
                            {day.isToday && !evidenceFailed && (
                              <p
                                className={cn(
                                  "mt-1 flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground",
                                  evidencePending && "invisible relative"
                                )}
                                aria-hidden={evidencePending || undefined}
                              >
                                Add activity:
                                {(
                                  [
                                    ["/empty-workout", "Empty workout"],
                                    ["/run", "Free run"],
                                  ] as const
                                ).map(([to, label]) => (
                                  <Link
                                    key={to}
                                    to={to}
                                    tabIndex={evidencePending ? -1 : undefined}
                                    onClick={() => haptic("light")}
                                    className={buttonClasses({
                                      variant: "ghost",
                                    })}
                                  >
                                    {label}
                                  </Link>
                                ))}
                                {evidencePending && (
                                  <span className="ds-skeleton visible absolute inset-y-2 left-0 w-2/3 rounded bg-muted dark:bg-muted/60" />
                                )}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Card>
          </section>
          <section className="space-y-2" aria-label="Programme setup">
            <SectionHeading size="compact">Plan settings</SectionHeading>
            <ul className="@container rounded-xl bg-card overflow-hidden surface-flat">
              <SettingsRow
                icon={CalendarCog}
                label="Usual weekly layout"
                disabled={
                  sessionBusy ||
                  readiness !== "ready" ||
                  (resetMode && !canResetLayout)
                }
                onClick={() => setLayout(true)}
              />
              <SettingsRow
                icon={LiftIcon}
                tone="lifting"
                label="Lift plan"
                to="/settings/lift-plan"
              />
              <SettingsRow
                icon={RunIcon}
                tone="running"
                label="Run plan"
                to="/settings/run-plan"
              />
              {programState.workouts.length > 0 &&
                typeof startTrainingBlock === "function" &&
                (programState.trainingBlock ||
                  !blockOfferBlockedByRace({
                    runMode: profile?.runMode,
                    raceDistance: profile?.raceGoal?.distance,
                    raceTargetDate: profile?.raceGoal?.targetDate,
                    today: todayKey,
                  })) && (
                  <SettingsRow
                    icon={CalendarRange}
                    label={
                      programState.trainingBlock
                        ? `Training block · ${goalLabel(programState.trainingBlock.focus)}`
                        : "Start a training block"
                    }
                    disabled={readiness !== "ready"}
                    onClick={() => {
                      setBlockSheet(
                        programState.trainingBlock ? "detail" : "create"
                      );
                    }}
                  />
                )}
            </ul>
            {sessionBusy && (
              <p className="text-xs text-muted-foreground">
                Finish or resolve your current session before changing the usual
                week.
              </p>
            )}
          </section>
        </>
      )}
      {blockSheet !== null &&
        user?.uid &&
        programState &&
        typeof startTrainingBlock === "function" &&
        typeof adoptLegacyTrainingBlock === "function" &&
        typeof releaseTrainingBlock === "function" &&
        typeof keepTrainingBlockFocus === "function" && (
          <TrainingBlockCard
            uid={user.uid}
            block={programState.trainingBlock}
            currentFocus={programState.primaryGoal ?? "general"}
            experience={profile?.experience}
            liftDaysPerWeek={programState.workouts.length}
            mainCompoundIds={[
              ...new Set(
                programState.workouts
                  .flatMap((w) => w.exercises)
                  .filter((ex) => ex.isAccessory === false)
                  .map((ex) => ex.exerciseId)
              ),
            ].slice(0, 3)}
            trainingWhy={profile?.trainingWhy?.trim() ?? ""}
            raceTaperActive={blockOfferBlockedByRace({
              runMode: profile?.runMode,
              raceDistance: profile?.raceGoal?.distance,
              raceTargetDate: profile?.raceGoal?.targetDate,
              today: todayKey,
            })}
            onStart={startTrainingBlock}
            onAdoptLegacy={adoptLegacyTrainingBlock}
            onRelease={releaseTrainingBlock}
            onKeepFocus={keepTrainingBlockFocus}
            hideRunningRow
            hideCreateRow
            createOpen={blockSheet === "create"}
            onCreateOpenChange={(open) => {
              if (!open) setBlockSheet(null);
            }}
            detailOpen={blockSheet === "detail"}
            onDetailOpenChange={(open) => {
              if (!open) setBlockSheet(null);
            }}
          />
        )}
      {move && programState && profile && (
        <MoveRunSheet
          runs={eligibleRuns}
          allRuns={programState.runDays ?? []}
          savedRuns={claims.runs}
          runDescriptions={Object.fromEntries(
            model.days
              .flatMap((day) => day.activities)
              .filter((activity) => activity.runDay?.id)
              .map((activity) => [activity.runDay!.id!, activity.meta])
          )}
          weekSchedule={profile.weekSchedule ?? []}
          todayKey={todayKey}
          unit={resolveDistanceUnit(profile.preferredDistanceUnit)}
          nextLiftName={model.nextLiftName ?? undefined}
          initialRunId={move.id}
          blocked={!canEdit}
          goalDay={goalDayName(profile.raceGoal)}
          onClose={() => setMove(null)}
          days={model.days}
          onMove={moveRunDay}
          doneIds={doneRunIds}
          longRunOffer={claims.longRunOffer}
          mondayLift={mondayLift}
          lastWeeks={programState.runWeekHistory}
          onCarry={carryRunToMonday}
          onResult={handleResult}
        />
      )}
      {layout && (
        <ScheduleLayoutSheet
          open
          guided={resetMode}
          profile={profile}
          programState={programState}
          onClose={() => setLayout(false)}
          onSaved={() => {
            if (!resetMode || !user?.uid) return;
            setResetResult({
              kind: "layout",
              status: "applied",
              text: "Your usual weekly layout is saved. Your completed sessions stay in your history.",
              uid: user.uid,
            });
            trackLifecycle("week_reset_completed", {
              weekResetAction: "usual_layout",
              weekResetOutcome: "applied",
            });
          }}
          updateProfile={async (data, options) => {
            assertLayoutIdle();
            return updateProfile(data, options);
          }}
          refreshRunSchedule={async (options) => {
            assertLayoutIdle();
            return refreshRunSchedule(options);
          }}
          regenerateProgram={async (goal, target, options) => {
            assertLayoutIdle();
            return regenerateProgram(goal, target, options);
          }}
        />
      )}
    </PageShell>
  );
}
