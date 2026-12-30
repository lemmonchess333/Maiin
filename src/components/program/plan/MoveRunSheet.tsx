import type { WorkspaceDay } from "@/lib/trainingPlanWorkspace";
import { planUndo, type UndoRunMove } from "@/lib/runMoveUndo";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import { m } from "framer-motion";
import { EASE_MOVE } from "@/lib/motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { optionTile } from "@/components/ui/buttonClasses";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ChevronLeft } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Banner } from "@/components/ui/Banner";
import { Card } from "@/components/ui/Card";
import { OptionMark } from "@/components/ui/OptionMark";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
  weekPosition,
} from "@/lib/dateHelpers";
import { formatShortWeekdayDayMonth, formatWeekday } from "@/utils/formatters";
import {
  resolveRunMoveOptions,
  swapsPlannedRun,
  runMoveSourceSignature,
  runMoveCompletionEvidence,
  type MoveBlockReason,
  type MoveWarning,
  type RunMoveOption,
  type RunMovePrecondition,
} from "@/lib/runReschedule";
import type { LongRunOffer } from "@/features/program/carriedRun";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import type { ProgramOutcome } from "@/features/program/programOutcome";
import { runCalled } from "@/lib/crowdedWeek";
import type { SavedRun } from "@/lib/savedRuns";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { runTemplateName } from "@/lib/runLabels";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { buildMoveRunPreview } from "@/lib/hybridTrainingPath";
import { cn } from "@/lib/utils";

/** One run, or one day, to pick. Its radio is there for a keyboard and a
 *  screen reader and is not drawn: the mark and the tile say what is
 *  picked, as in every other list of options. */
const OPTION_ROW =
  "relative flex min-h-[44px] items-center gap-3 rounded-xl p-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary";

interface Props {
  runs: ScheduledRunDay[];
  allRuns: ScheduledRunDay[];
  savedRuns: readonly SavedRun[];
  runDescriptions?: Record<string, string>;
  days?: WorkspaceDay[];
  weekSchedule: ScheduleDay[];
  todayKey: string;
  /** The runner's unit: a long run's name carries its distance. */
  unit: DistanceUnit;
  nextLiftName?: string;
  initialRunId?: string;
  /** Completion evidence or a session can change while the sheet is open. */
  blocked: boolean;
  /** The goal's last day, as `goalDayName` names it. */
  goalDay?: string;
  /** The planned runs already done, by a saved run or by hand. */
  doneIds: ReadonlySet<string>;
  /** D4: Sunday's long run, which can also go to tomorrow. */
  longRunOffer: LongRunOffer | null;
  /** What Monday's lift does then (`liftBesideCarriedLine`), when it is one
   *  that works the legs. */
  mondayLift?: string | null;
  /** The weeks just ended, for a move beside last Sunday's long run. */
  lastWeeks?: Parameters<typeof resolveRunMoveOptions>[0]["lastWeeks"];
  onCarry: (id: string) => Promise<ProgramOutcome>;
  onClose: () => void;
  onMove: (
    id: string,
    target: number,
    expected: RunMovePrecondition
  ) => Promise<ProgramOutcome>;
  onResult: (
    outcome: ProgramOutcome,
    message: string,
    undo?: UndoRunMove | null
  ) => void;
}

/** Why a day is not offered. `goalDay` names the goal's last day: "Race
 *  day", or for a goal run on your own "Your 10K" (Run9). */
function blockCopy(reason: MoveBlockReason, goalDay: string): string {
  switch (reason) {
    case "same":
      return "Current day";
    case "past":
      return "That date has passed";
    case "occupied":
      return "A run is already here";
    case "race":
      return `${goalDay} stays on its date`;
    case "post_race":
      return goalDay === "Race day"
        ? "After this week’s race"
        : `After ${goalDay.replace(/^Your/, "your")}`;
    case "malformed":
      return "This date is unavailable";
  }
}
/** A day past the week: Monday, for Sunday's long run (D4). */
const TOMORROW = 7;
const MONDAYS_RUN_OUT =
  "Monday’s own run comes out, and next week’s other runs are lighter.";

/** A day a run can go to by changing places with the one on it (D4). */
function swapCopy(option: RunMoveOption): string | null {
  return swapsPlannedRun(option) && option.swapWith
    ? `Swap with ${formatWeekday(parseLocalDate(option.date))}’s ${runCalled(option.swapWith)}`
    : null;
}
const SWAP_WARNING_COPY: Record<MoveWarning, string> = {
  clashes_lift: "A demanding run will share a lifting day.",
  beside_hard: "Two demanding runs will be on days in a row.",
};
const warningCopy = (option: RunMoveOption, warning: MoveWarning) =>
  (option.swapWith ? SWAP_WARNING_COPY : WARNING_COPY)[warning];

const WARNING_COPY: Record<MoveWarning, string> = {
  clashes_lift: "This demanding run will share a lifting day.",
  beside_hard: "This demanding run will be beside another demanding run.",
};

function dateLabel(key: string): string {
  return formatShortWeekdayDayMonth(parseLocalDate(key));
}

function plannedRunName(run: ScheduledRunDay, unit: DistanceUnit): string {
  const template = RUN_TEMPLATES.find(
    (t) => t.id === (run.userOverride || run.templateId)
  );
  return template
    ? runTemplateName(template.name, unit)
    : `${run.type.charAt(0).toUpperCase()}${run.type.slice(1)} run`;
}

/** One local draft. It unmounts on close, so a new opening reads fresh truth. */
export default function MoveRunSheet({
  runs,
  allRuns,
  days,
  savedRuns,
  runDescriptions,
  weekSchedule,
  todayKey,
  unit,
  nextLiftName,
  initialRunId,
  blocked,
  goalDay = "Race day",
  doneIds,
  longRunOffer,
  mondayLift,
  lastWeeks,
  onCarry,
  onClose,
  onMove,
  onResult,
}: Props) {
  const still = useReducedMotion();
  const initial = runs.find((r) => r.id === initialRunId) ?? runs[0];
  const [selectedId, setSelectedId] = useState(initial?.id ?? "");
  const [expected, setExpected] = useState<RunMovePrecondition | null>(
    initial
      ? {
          sourceSignature: runMoveSourceSignature(initial),
          todayKey,
          completionEvidence: runMoveCompletionEvidence(allRuns, savedRuns),
        }
      : null
  );
  const [target, setTarget] = useState<number | null>(null);
  const [review, setReview] = useState(false);
  const [reviewContext, setReviewContext] = useState("");
  const [reviewSource, setReviewSource] = useState<ScheduledRunDay | null>(
    null
  );
  const [acknowledged, setAcknowledged] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [review]);
  const source = runs.find((r) => r.id === selectedId);
  const stale =
    blocked ||
    !source ||
    !expected ||
    expected.todayKey !== todayKey ||
    expected.completionEvidence !==
      runMoveCompletionEvidence(allRuns, savedRuns) ||
    expected.sourceSignature !== runMoveSourceSignature(source);
  const toTomorrow =
    longRunOffer?.when === "tomorrow" && longRunOffer.run.id === source?.id;
  const mondayType = weekSchedule.find((d) => d.day === 1)?.type;
  const mondayRuns = mondayType === "run" || mondayType === "both";
  const options = useMemo(() => {
    if (!source) return [];
    const inWeek = resolveRunMoveOptions({
      source,
      runDays: allRuns,
      lastWeeks,
      weekSchedule,
      todayKey,
      doneIds,
    }).sort((a, b) => weekPosition(a.dayIndex) - weekPosition(b.dayIndex));
    return toTomorrow
      ? [
          ...inWeek,
          {
            dayIndex: TOMORROW,
            date: localDateString(addLocalDays(parseLocalDate(todayKey), 1)),
            available: true,
          } satisfies RunMoveOption,
        ]
      : inWeek;
  }, [source, allRuns, lastWeeks, weekSchedule, todayKey, doneIds, toTomorrow]);
  const option = options.find((o) => o.dayIndex === target);
  const warning = option?.warning;
  const rhythmPreview = useMemo(
    () => buildMoveRunPreview(allRuns, weekSchedule, source, target),
    [allRuns, weekSchedule, source, target]
  );
  function otherActivities(date: string) {
    return (
      days
        ?.find((d) => d.dateKey === date)
        ?.activities.filter(
          (a) => !a.runDay?.id || a.runDay.id !== selectedId
        ) ?? []
    );
  }
  const companions = option?.date ? otherActivities(option.date) : [];
  const previewContext = `${selectedId}|${target}|${option?.date}|${warning}|${JSON.stringify([weekSchedule, companions.map((a) => [a.id, a.title, a.completed])])}`;
  const staleReview = review && reviewContext !== previewContext;
  const valid = !stale && !staleReview && !!option?.available;
  const changed = target !== null;

  function closeRequested() {
    if (pending.current) return;
    if (changed) setDiscard(true);
    else onClose();
  }
  function back() {
    if (pending.current) return;
    if (review) {
      setReview(false);
      setAcknowledged(false);
    } else closeRequested();
  }

  async function confirm() {
    if (!valid || !source?.id || !expected || !option || pending.current)
      return;
    if (warning && !acknowledged) return;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      const result =
        option.dayIndex === TOMORROW
          ? await onCarry(source.id)
          : await onMove(source.id, option.dayIndex, expected);
      if (result.status === "applied" || result.status === "queued") {
        const message =
          plannedRunName(source, unit) + " moved to " + dateLabel(option.date);
        // A carry into next week has its own undo on Monday.
        if (
          result.status === "applied" &&
          days &&
          option.dayIndex !== TOMORROW
        ) {
          onResult(
            result,
            message,
            planUndo(
              {
                todayKey,
                runs: allRuns,
                logged: savedRuns,
                layout: weekSchedule,
              },
              source.id,
              option.dayIndex,
              option.swapWith
            )
          );
        } else onResult(result, message);
        onClose();
      } else {
        setError(
          result.status === "declined"
            ? (result.reason ??
                "Your plan changed. Keep this week and review the latest dates.")
            : "Couldn’t move this run. Your change is still here. Try again."
        );
      }
    } catch {
      setError("Couldn’t move this run. Your change is still here. Try again.");
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      <BottomSheet
        open
        onBack={back}
        title={review ? "Review change" : "Move a run"}
        description="This week only. Your usual weekly layout stays the same."
        onOpenChange={(open) => {
          if (!open) closeRequested();
        }}
        dismissible={!saving && !discard}
        maxHeight="max-h-[90dvh]"
      >
        <div className="overflow-y-auto overscroll-contain px-[16px] py-4 space-y-4">
          <h2 ref={heading} tabIndex={-1} className="sr-only">
            {review
              ? "Review selected run change"
              : "Choose a run and destination"}
          </h2>
          {review ? (
            <>
              <Button
                variant="ghost"
                className="-ml-[16px]"
                onClick={back}
                disabled={saving}
                leftIcon={<ChevronLeft className="size-4" />}
              >
                Edit destination
              </Button>
              <h2 className="text-base font-semibold">
                {reviewSource
                  ? plannedRunName(reviewSource, unit)
                  : "Planned run"}
              </h2>
              {reviewSource?.id && runDescriptions?.[reviewSource.id] && (
                <p className="text-sm text-muted-foreground">
                  {runDescriptions[reviewSource.id]}
                </p>
              )}
              {source && option && (
                <Card
                  size="compact"
                  tone="flat"
                  className="flex flex-wrap items-center gap-x-[16px] gap-y-2"
                >
                  <div>
                    <p className="text-xs text-muted-foreground">From</p>
                    <p className="text-sm font-semibold">
                      {dateLabel(reviewSource?.date ?? source.date!)}
                    </p>
                  </div>
                  {/* The arrow goes with the day it points at, so at larger
                      text they take the second line together. */}
                  <div className="flex items-center gap-[16px]">
                    <ArrowRight
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="text-xs text-muted-foreground">To</p>
                      <p className="text-sm font-semibold">
                        {dateLabel(option.date)}
                      </p>
                    </div>
                  </div>
                </Card>
              )}
              {option && source?.date && swapCopy(option) && (
                <p className="text-sm font-semibold">
                  {formatWeekday(parseLocalDate(option.date))}’s{" "}
                  {runCalled(option.swapWith!)} moves to{" "}
                  {dateLabel(source.date)}.
                </p>
              )}
              {option?.dayIndex === TOMORROW && mondayRuns && (
                <p className="text-sm font-semibold">{MONDAYS_RUN_OUT}</p>
              )}
              {option?.dayIndex === TOMORROW && mondayLift && (
                <p className="text-sm font-semibold">{mondayLift}</p>
              )}
              {option && warning && (
                <div className="space-y-2">
                  <Banner
                    variant="warning"
                    description={warningCopy(option, warning)}
                  />
                  <label className="flex items-start gap-3 min-h-[44px] py-2 text-sm">
                    <input
                      type="checkbox"
                      checked={acknowledged}
                      onChange={(e) => setAcknowledged(e.target.checked)}
                      disabled={saving}
                      className="size-5 shrink-0 accent-primary"
                    />
                    <span>Keep this destination</span>
                  </label>
                </div>
              )}
              <p className="text-sm text-muted-foreground">
                {nextLiftName && !(option?.dayIndex === TOMORROW && mondayLift)
                  ? `Your next lift stays ${nextLiftName}. `
                  : ""}
                Completed sessions stay as logged.
              </p>
            </>
          ) : (
            <>
              <fieldset className="min-w-0 space-y-2" disabled={saving}>
                <legend className="mb-2 text-base font-semibold">
                  Planned run
                </legend>
                {runs.map((run) => (
                  <label
                    key={run.id}
                    aria-label={`${plannedRunName(run, unit)} on ${run.date ? dateLabel(run.date) : "unknown date"}`}
                    className={cn(
                      OPTION_ROW,
                      optionTile(selectedId === run.id, "sheet")
                    )}
                  >
                    <input
                      type="radio"
                      name="move-source"
                      checked={selectedId === run.id}
                      onChange={() => {
                        setSelectedId(run.id!);
                        setExpected({
                          sourceSignature: runMoveSourceSignature(run),
                          todayKey,
                          completionEvidence: runMoveCompletionEvidence(
                            allRuns,
                            savedRuns
                          ),
                        });
                        setTarget(null);
                        setAcknowledged(false);
                        setError("");
                      }}
                      className="sr-only"
                    />
                    <OptionMark picked={selectedId === run.id} />
                    <span>
                      <span className="block font-semibold">
                        {plannedRunName(run, unit)}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {run.date ? dateLabel(run.date) : "Date unavailable"}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <fieldset
                className="min-w-0 space-y-2"
                disabled={saving || stale}
              >
                <legend className="mb-2 text-base font-semibold">
                  Move to
                </legend>
                <div
                  data-testid="move-run-rhythm-preview"
                  className="flex gap-1 overflow-x-auto p-1"
                >
                  {options.map((candidate) => {
                    const selected = target === candidate.dayIndex;
                    const slot = rhythmPreview.find(
                      (s) => s.dayIndex === candidate.dayIndex
                    );
                    const label = candidate.date
                      ? dateLabel(candidate.date)
                      : "Date unavailable";
                    const details = otherActivities(candidate.date);
                    const reason = candidate.blockReason
                      ? blockCopy(candidate.blockReason, goalDay)
                      : candidate.warning
                        ? warningCopy(candidate, candidate.warning)
                        : "";
                    return (
                      <label
                        key={candidate.dayIndex}
                        className={cn(
                          "relative flex min-w-11 flex-1 flex-col items-center gap-2 rounded-full py-3 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary",
                          candidate.available
                            ? "bg-card"
                            : "text-muted-foreground",
                          selected && "bg-running/10"
                        )}
                      >
                        <input
                          type="radio"
                          className="sr-only"
                          name="move-destination"
                          checked={selected}
                          disabled={!candidate.available}
                          aria-label={[
                            candidate.dayIndex === TOMORROW
                              ? "Tomorrow, " + label
                              : label,
                            swapCopy(candidate),
                            candidate.dayIndex === TOMORROW &&
                              mondayRuns &&
                              MONDAYS_RUN_OUT,
                            candidate.dayIndex === TOMORROW && mondayLift,
                            ...details.map((a) => a.title),
                            reason,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                          onChange={() => {
                            setTarget(candidate.dayIndex);
                            setAcknowledged(false);
                            setError("");
                          }}
                        />
                        {selected && (
                          <m.span
                            layoutId="destination-day"
                            transition={{
                              duration: still ? 0 : 0.4,
                              ease: EASE_MOVE,
                            }}
                            className="absolute inset-0 rounded-full border-2 border-foreground"
                          />
                        )}
                        <span>{slot?.shortLabel}</span>
                        <span className="font-mono font-bold tabular-nums">
                          {candidate.date
                            ? Number(candidate.date.slice(-2))
                            : "–"}
                        </span>
                        <span
                          className="flex h-3 items-center gap-1"
                          aria-hidden="true"
                        >
                          {slot?.hasLift && (
                            <span className="size-2 rotate-45 rounded-[2px] bg-lifting" />
                          )}
                          {slot?.hasRun && (
                            <m.span
                              layoutId={
                                selected ||
                                (target === null &&
                                  source?.dayIndex === candidate.dayIndex)
                                  ? "moving-run"
                                  : undefined
                              }
                              transition={{
                                duration: still ? 0 : 0.4,
                                ease: EASE_MOVE,
                              }}
                              className="size-2 rounded-full bg-running"
                            />
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {options.map(
                  (o) =>
                    (o.swapWith || o.dayIndex === TOMORROW) && (
                      <p
                        key={o.dayIndex}
                        className="text-sm text-muted-foreground"
                      >
                        {o.dayIndex === TOMORROW ? "Tomorrow, " : ""}
                        {o.date && dateLabel(o.date)}
                        {swapCopy(o) && (
                          <span className="block">{swapCopy(o)}</span>
                        )}
                        {o.dayIndex === TOMORROW && mondayRuns && (
                          <span className="block">{MONDAYS_RUN_OUT}</span>
                        )}
                        {o.dayIndex === TOMORROW && mondayLift && (
                          <span className="block">{mondayLift}</span>
                        )}
                      </p>
                    )
                )}
                {options.map((o) =>
                  o.blockReason &&
                  o.blockReason !== "same" &&
                  o.blockReason !== "past" ? (
                    <p
                      key={o.dayIndex}
                      className="text-xs text-muted-foreground"
                    >
                      {o.date ? dateLabel(o.date) + " · " : ""}
                      <span>{blockCopy(o.blockReason, goalDay)}</span>
                    </p>
                  ) : null
                )}
              </fieldset>
            </>
          )}
          {option?.date && source && (
            <div
              role="status"
              className="space-y-3 rounded-2xl bg-card p-4 surface-flat"
            >
              <p className="text-sm font-semibold">
                {review
                  ? "On the new day"
                  : (source.date ? dateLabel(source.date) + " → " : "") +
                    dateLabel(option.date)}
              </p>
              <div className="flex items-center gap-2 text-sm">
                <RunIcon className="size-5 text-running" />
                {plannedRunName(reviewSource ?? source, unit)}
              </div>
              {companions.map((a) => (
                <m.div
                  key={a.id}
                  initial={still ? false : { opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-center gap-2 text-sm"
                >
                  {a.kind === "lift" ? (
                    <LiftIcon className="size-5 text-lifting" />
                  ) : (
                    <RunIcon className="size-5 text-running" />
                  )}
                  {a.title}
                  {a.completed ? " · Done" : ""}
                </m.div>
              ))}
              {!companions.length && (
                <p className="text-xs text-muted-foreground">
                  {rhythmPreview.find((s) => s.isTarget)?.hasLift
                    ? "Also a lifting day"
                    : "No other sessions that day"}
                </p>
              )}
              {!review && warning && (
                <p className="text-sm text-muted-foreground">
                  {warningCopy(option, warning)}
                </p>
              )}
            </div>
          )}
          {!saving && (stale || staleReview) && (
            <Banner
              variant="neutral"
              description="Your plan or session changed. Close this draft and review the latest week."
            />
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive-strong">
              {error}
            </p>
          )}
          <div className="space-y-2">
            {review ? (
              <Button
                variant="sport"
                fullWidth
                loading={saving}
                disabled={!valid || (!!warning && !acknowledged)}
                onClick={() => void confirm()}
              >
                Confirm change
              </Button>
            ) : (
              <Button
                variant="sport"
                fullWidth
                disabled={!valid}
                onClick={() => {
                  setReviewContext(previewContext);
                  setReviewSource(source ? { ...source } : null);
                  setReview(true);
                  setAcknowledged(false);
                }}
              >
                Review change
              </Button>
            )}
            <Button
              variant="ghost"
              fullWidth
              disabled={saving}
              onClick={onClose}
            >
              {review ? "Keep current week" : "Cancel"}
            </Button>
          </div>
        </div>
        {/* Keep the confirmation inside the drawer's portal. Vaul hides
            content outside that portal from assistive technology. */}
        <ConfirmDialog
          open={discard}
          overSheet
          title="Discard this change?"
          description="Your saved week will stay the same."
          confirmLabel="Discard change"
          cancelLabel="Keep editing"
          onConfirm={onClose}
          onCancel={() => setDiscard(false)}
        />
      </BottomSheet>
    </>
  );
}
