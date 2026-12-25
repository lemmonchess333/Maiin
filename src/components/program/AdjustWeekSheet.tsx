/**
 * Adjust-this-week sheet (Run13 lock, retention-audit RUN-02).
 *
 * The proactive counterpart to the reactive FellBehindSheet: a runner can
 * say something hurts, or they are ill, tired or short of time BEFORE
 * misses accumulate, instead of waiting for the Monday fell-behind flag.
 *
 * A THIN composition over the writers, with no scheduler math of its own:
 *   - "Something hurts" and "I'm ill" (D2, `RunPauseStep`) ease the runs or
 *     take them off until the person says it is better. "I'm not feeling
 *     100%" stood here and swapped the hard runs of one week, whatever was
 *     wrong
 *   - "I'm tired" is an easier week (quality→easy swaps, previewed
 *     day-by-day)
 *   - "My week is crowded" is as many runs as fit, the rest "Not this
 *     week" (D1, `CrowdedWeekStep`). It used to re-plan the race from
 *     today, which gave back the same week; that stays on the fell-behind
 *     sheet
 *   - every change is PREVIEWED and applied only on an explicit tap
 *   - the race date is NEVER changed here
 *   - not a medical feature: it says what the plan does and who to see,
 *     never what is wrong or what to do about it
 *   - what hurts or that someone is ill is a health detail: analytics hears
 *     that the week changed, and not why
 *
 * RUN-EASE-01 moved the easier week off N per-day `overrideRunDay` calls
 * onto one `applyEaseWeek` command. The composition is still thin, but a
 * half-eased week is no longer reachable and — the point — the server
 * snapshots the pre-ease runs, so Undo is a row on this sheet for the rest
 * of the week rather than an 8-second toast holding the only copy.
 *
 * Mounted by ProgrammeRunSection, opened from the Adjust this week row on
 * the race card (not in recovery and not after the race) and on the card of
 * a plan with no race date (D1), and from the ease-week nudge on every plan
 * with runs (Eng1 call 17). The crowded week is offered where there are two
 * or more runs left, never in race week or a week back from a long break,
 * which the plan has already cut. The sheet owns the A6 eased-week marker
 * itself, so a caller cannot forget it.
 */
import { isRunWalkTemplateId } from "@/lib/workoutTemplates";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CalendarMinus, Feather } from "lucide-react";
import BottomSheet from "@/components/ui/BottomSheet";
import Button from "@/components/ui/Button";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import { clearEasedWeekKey, setEasedWeekKey } from "@/lib/easeWeekNudgeMarkers";
import {
  planEasierWeek,
  type EasySwap,
  type HeldLongRun,
} from "@/lib/adjustWeek";
import {
  crowdedWeekChoices,
  runsCounted,
  type CrowdedWeek,
  type CrowdedWeekContext,
} from "@/lib/crowdedWeek";
import { isNotThisWeek } from "@/lib/scheduledRunStatus";
import { runTemplateName } from "@/lib/runLabels";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { track } from "@/lib/programAnalytics";
import type { ScheduleDay } from "@/lib/scheduleUtils";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import {
  changeStands,
  type ProgramOutcome,
} from "@/features/program/programOutcome";
import type { RunPauseChange } from "@/features/program/runPauseChange";
import {
  PAUSE_REASONS,
  PAUSE_SAVED,
  pauseReasonOf,
  runsAreOff,
  type PauseReason,
  type RunPause,
} from "@/lib/runPause";
import CrowdedWeekStep from "./CrowdedWeekStep";
import { RunPauseAsk, RunPauseStatus } from "./RunPauseStep";

type Intent = "crowded" | "easier";
type Step =
  | { kind: "intent" }
  | { kind: "pause"; reason: PauseReason }
  | { kind: "preview-easier"; intent: Intent; swaps: EasySwap[] }
  | { kind: "crowded" };

interface AdjustWeekSheetProps {
  open: boolean;
  /** The reader's unit: a long run is named in it. */
  unit: DistanceUnit;
  onClose: () => void;
  runDays: ScheduledRunDay[];
  /** The plan builds to a race, whose date the sheet says stays put. */
  hasRace: boolean;
  /** What the crowded week's cut is read with (`planCrowdedWeek`). */
  crowdedWeek: CrowdedWeekContext;
  /** The person's week, for a day a run could move to. */
  weekSchedule: ScheduleDay[];
  /** D1: take the runs that don't fit out of the week, in one command, and
   *  put them back. A refusal is said by the writer. */
  applyCrowdedWeek: (runDayIds: readonly string[]) => Promise<ProgramOutcome>;
  revertCrowdedWeek: () => Promise<ProgramOutcome>;
  /** D2: what the plan is doing about something that hurts, or an illness,
   *  until it is better; null when nothing is. */
  pause?: RunPause | null;
  /** D2: save what the person said. A refusal is said by the writer. */
  changeRunPause: (change: RunPauseChange) => Promise<ProgramOutcome>;
  /** D2, D3: called once it is saved, for what follows it in race week. */
  onRunPauseChanged?: (change: RunPauseChange) => void;
  /**
   * Apply the whole easier week as ONE command; resolves to the number of
   * runs the SERVER actually changed, or null if it failed.
   *
   * Was a per-day `overrideRunDay` loop, declared `=> void` — which is how
   * a missing `await` survived here, since a void return makes forgetting
   * to await type-correct. Two things changed with it: the week is now
   * atomic (a half-eased week is no longer reachable), and the server
   * stashes the pre-ease runs so Undo outlives the toast that used to hold
   * the only copy.
   */
  applyEaseWeek: (
    swaps: ReadonlyArray<{ key: string | number; toTemplateId: string }>
  ) => Promise<number | null>;
  /** Restore the pre-ease week from that server snapshot. Resolves with the
   *  server's own sentence when it REFUSES — the ordering rule declines with
   *  "Undo the deload week first, then the easier week.", which is the one
   *  piece of information that makes the refusal actionable. */
  revertEaseWeek: () => Promise<{ ok: boolean; message?: string }>;
  /**
   * Whether an easier week is currently applied AND still undoable — i.e.
   * the server holds a snapshot for the week the athlete is in. Drives the
   * persistent Undo row, which is the whole point: the 8-second toast only
   * ever caught the immediate mistake, and an athlete who felt better on
   * Tuesday had no way back at all.
   */
  easedThisWeek?: boolean;
  /** Run14: when the sheet is opened FROM the ease-week nudge, skip the
   *  intent chooser and land straight on the easier-week preview (the
   *  nudge already established the intent). Omitted for the normal
   *  "Adjust this week" entry, which still opens on the chooser. */
  initialIntent?: Intent;
  /**
   * Whose week this is. Required, and used ONLY for the A6 eased-week
   * marker the sheet maintains itself.
   *
   * It was a pair of optional `onEasedApplied` / `onEaseUndone` callbacks,
   * and the optionality did exactly what optionality does: this sheet is
   * mounted from two places, and the Settings one passed neither. So an
   * ease applied from Settings recorded no marker and never produced the
   * following week's bounce line, while an undo from Settings left a
   * marker set from the cockpit standing — the app would report recovering
   * from a reduction that had been restored.
   *
   * Owning the marker here is the same lesson as typing `overrideRunDay`
   * `=> Promise<boolean>` instead of `=> void`: the fix for a caller that
   * can forget is to stop asking it to remember.
   */
  uid: string;
  /** Run20 (5): the day a new runner's first weeks end, for the eased runs
   *  (`planEasierWeek`). */
  newRunnerUntil?: string | null;
  /** Eng1 call 16: the highest long run the block has held, for the eased
   *  long run, a rung under it (`planEasierWeek`). */
  heldLong?: HeldLongRun | null;
}

const PAUSE_ROWS: readonly PauseReason[] = ["hurts", "ill"];

const INTENTS: Array<{ id: Intent; label: string; hint: string }> = [
  {
    id: "easier",
    label: "I’m tired",
    hint: "Swap faster runs to easy pace this week",
  },
  {
    id: "crowded",
    label: "My week is crowded",
    hint: "Keep the runs that fit",
  },
  // No "keep the plan as is" chip — it was a pure no-op (it just dismissed the
  // sheet). Swiping the sheet down / tapping outside already means "no change",
  // so a dedicated row was a control that led back to where you started. The
  // sheet's own dismissal IS the "keep as is" path.
];

/** What the sheet was told about the week, as last applied to the step. */
interface StepInputs {
  open: boolean;
  noEase: boolean;
  initialIntent: Intent | undefined;
  swaps: EasySwap[];
}

/**
 * The step once the sheet's inputs have been applied to it.
 *
 * Run14: opened from the ease-week nudge → jump past the chooser to the
 * easier-week preview. Only the easier intent skips the chooser; the nudge
 * never sends "crowded". A week that is already eased has no ease
 * left to preview, so an open preview falls back to the chooser, where the
 * Undo row is.
 */
function applyStepInputs(current: Step, inputs: StepInputs): Step {
  const { open, noEase, initialIntent, swaps } = inputs;
  if (!open) return current;
  if (noEase) {
    return current.kind === "preview-easier" ? { kind: "intent" } : current;
  }
  if (initialIntent === "easier") {
    return { kind: "preview-easier", intent: initialIntent, swaps };
  }
  return current;
}

/** One thing to say about the week. */
function ChoiceRow({
  label,
  hint,
  disabled,
  onClick,
}: {
  label: string;
  hint: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="w-full min-h-[56px] flex items-center gap-[12px] rounded-xl bg-muted px-[16px] py-3 text-left active:scale-[0.97] transition-transform disabled:opacity-50 disabled:pointer-events-none chip-edge"
    >
      <div className="flex-1 min-w-0">
        <span className="block text-sm font-semibold text-foreground">
          {label}
        </span>
        <span className="text-micro text-muted-foreground">{hint}</span>
      </div>
      <ArrowRight
        className="size-[16px] text-muted-foreground shrink-0"
        aria-hidden="true"
      />
    </button>
  );
}

/** The runs from today, in one string, to tell a week that changed. */
const runsLeftOf = (runDays: readonly ScheduledRunDay[], today: string) =>
  runDays
    .filter((run) => (run.date ?? "") >= today)
    .map((run) => `${run.date} ${run.userOverride || run.templateId}`)
    .join(",");

/** What to say once a change has landed. A new runner's week can be as easy
 *  as this already, and one taken back the same day is as it was. */
function pauseSavedAs(
  change: RunPauseChange,
  pause: RunPause | null,
  before: string,
  after: string
): keyof typeof PAUSE_SAVED {
  if (change.kind === "better")
    return pause?.undo &&
      runsLeftOf(pause.undo.runDays, localDateString()) === after
      ? "takenBack"
      : "better";
  if (change.kind === "same") return "same";
  if (change.pause === "ladder") return "ladder";
  if (runsAreOff({ kind: change.pause })) return "off";
  return before === after ? "unchanged" : "eased";
}

export default function AdjustWeekSheet({
  open,
  unit,
  onClose,
  runDays,
  hasRace,
  crowdedWeek,
  weekSchedule,
  applyCrowdedWeek,
  revertCrowdedWeek,
  pause = null,
  changeRunPause,
  onRunPauseChanged,
  applyEaseWeek,
  revertEaseWeek,
  easedThisWeek = false,
  initialIntent,
  uid,
  newRunnerUntil = null,
  heldLong = null,
}: AdjustWeekSheetProps) {
  const todayKey = localDateString();
  // Nothing to ease by hand while a week is eased already, or while the
  // plan is easing the runs itself.
  const noEase = easedThisWeek || !!pause;
  const swaps = useMemo(
    () => planEasierWeek(runDays, todayKey, newRunnerUntil, heldLong),
    [runDays, todayKey, newRunnerUntil, heldLong]
  );

  // The inputs are applied on mount and again whenever one of them changes
  // (see applyStepInputs). Adjusted during render, not in an effect, so the
  // step is right on the frame that opens the sheet.
  const [step, setStep] = useState<Step>(() =>
    applyStepInputs({ kind: "intent" }, { open, noEase, initialIntent, swaps })
  );
  const [stepInputs, setStepInputs] = useState<StepInputs>({
    open,
    noEase,
    initialIntent,
    swaps,
  });
  if (
    stepInputs.open !== open ||
    stepInputs.noEase !== noEase ||
    stepInputs.initialIntent !== initialIntent ||
    stepInputs.swaps !== swaps
  ) {
    const inputs = { open, noEase, initialIntent, swaps };
    setStepInputs(inputs);
    setStep((current) => applyStepInputs(current, inputs));
  }
  const canCut = crowdedWeekChoices(runDays, todayKey, crowdedWeek).length > 0;
  // Run-walk runs have no faster ones to swap: its plan's card repeats a week.
  const runWalks =
    swaps.length === 0 &&
    runDays.some((rd) => isRunWalkTemplateId(rd.userOverride || rd.templateId));
  const cutRuns = runDays.filter(isNotThisWeek).length;
  const [applying, setApplying] = useState(false);
  const [undoing, setUndoing] = useState(false);
  // Toast callbacks outlive the render that created them. A shared ref also
  // blocks repeated Undo taps through those older callbacks.
  const pendingRef = useRef(false);
  const busy = applying || undoing;

  const close = (cancelled: boolean) => {
    if (cancelled && pendingRef.current) return;
    if (cancelled) track("adjust_week_cancelled");
    setStep({ kind: "intent" });
    setApplying(false);
    onClose();
  };

  const pickIntent = (intent: Intent) => {
    if (pendingRef.current || (easedThisWeek && intent !== "crowded")) return;
    track("adjust_week_intent_selected", { intent });
    if (intent === "crowded") {
      setStep({ kind: "crowded" });
      return;
    }
    setStep({ kind: "preview-easier", intent, swaps });
  };

  /**
   * Put the week back.
   *
   * Restores the server's pre-ease snapshot wholesale rather than replaying
   * each swap in reverse. That is the difference between an undo that works
   * for eight seconds and one that works all week: the reverse-replay
   * version could only ever restore what THIS component still had in
   * memory, so it died with the toast holding it — and it also restored the
   * days one at a time, which meant a failure halfway through left a week
   * that was neither eased nor whole.
   *
   * It also restores a swap the ATHLETE made before easing, which
   * reverse-replay could not: the snapshot is the week as it stood, not a
   * list of the changes we made to it.
   */
  const undoEase = async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setUndoing(true);
    try {
      const { ok, message } = await revertEaseWeek();
      if (!ok) {
        toast.error(message || "Couldn’t undo the easier week.");
        return;
      }
      track("adjust_week_applied", {
        intent: "easier",
        action: "easier_week_undone",
      });
      clearEasedWeekKey(uid);
      toast.success("Easier week undone. This week is back to plan.");
      close(false);
    } catch (err) {
      logger.error("[adjustWeek] easier-week undo failed", err);
      toast.error("Couldn’t undo the easier week. Try again.");
    } finally {
      pendingRef.current = false;
      setUndoing(false);
    }
  };

  const applyEasier = async (intent: Intent, previewSwaps: EasySwap[]) => {
    if (pendingRef.current || easedThisWeek) return;
    pendingRef.current = true;
    setApplying(true);
    try {
      /* ONE command, and the count is the SERVER's answer.

         Two shapes preceded this. First `for (const s of swaps)
         overrideRunDay(...)` with no await — N promises into the void,
         the enclosing try/catch blind to all of them, "3 runs eased"
         shown before a single write returned. Then the awaited version,
         honest about its count but still N transactions, so a half-eased
         week remained reachable and the only record of the originals was
         a React array that lived as long as a toast.

         Now the whole week is one transaction that snapshots what it
         replaced. `landed` comes back from the refetched document rather
         than the request, because the server silently skips a day that
         has since been completed, skipped, or turned into a race. */
      // A plan refresh must not silently add runs the athlete never previewed.
      const landed = await applyEaseWeek(previewSwaps);
      if (landed === null) {
        toast.error("Couldn’t adjust the week. Try again.");
        return;
      }
      if (landed === 0) {
        // The server refuses an ease that would change nothing, so this is
        // the belt to that braces — say something rather than close on a
        // silent no-op.
        toast.error("None of this week’s runs can be changed now.");
        return;
      }
      // A6: record the week so next week's bounce check can read this
      // week's quality against it. Written only once the command has
      // COMMITTED, so a failed ease never leaves a marker behind.
      setEasedWeekKey(uid, localWeekKey(new Date()));
      track("adjust_week_applied", {
        intent,
        action: "easier_week",
        swapCount: landed,
      });
      /* An easier week is a REDUCTION, and the evidence handoff asks that
         reducing work "give a bounded path back". The toast is the fast
         path for the immediate mistake; the durable one is the Undo row
         on this sheet, which stands for the rest of the week because the
         snapshot lives on the document rather than in this component. */
      toast.success(
        landed === 1
          ? "1 run eased this week."
          : `${landed} runs eased this week.`,
        {
          duration: 8000,
          action: { label: "Undo", onClick: () => void undoEase() },
        }
      );
      close(false);
    } catch (err) {
      logger.error("[adjustWeek] easier-week apply failed", err);
      toast.error("Couldn’t adjust the week. Try again.");
    } finally {
      pendingRef.current = false;
      setApplying(false);
    }
  };

  /** Put the runs of a crowded week back on their days. */
  const undoCrowded = async () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setUndoing(true);
    try {
      // A refusal or a failed save has already been said by the writer.
      if (!changeStands(await revertCrowdedWeek())) return;
      track("adjust_week_applied", {
        intent: "crowded",
        action: "crowded_week_undone",
      });
      toast.success("Your runs are back in the week.");
      close(false);
    } catch (err) {
      logger.error("[adjustWeek] crowded-week undo failed", err);
      toast.error("Couldn’t put those runs back. Try again.");
    } finally {
      pendingRef.current = false;
      setUndoing(false);
    }
  };

  // The toast's Undo is tapped renders after it was made, on a plan the cut
  // has changed since: it takes the newest undo, whose writer holds the
  // week as it stands and rolls back to it when the save is refused.
  const undoCrowdedRef = useRef(undoCrowded);
  useEffect(() => {
    undoCrowdedRef.current = undoCrowded;
  });

  const applyCrowded = async (week: CrowdedWeek) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setApplying(true);
    try {
      const out = [...week.out, ...week.missed];
      const outcome = await applyCrowdedWeek(out.map((run) => run.id));
      if (!changeStands(outcome)) return;
      track("adjust_week_applied", {
        intent: "crowded",
        action: "crowded_week",
        swapCount: out.length,
      });
      toast.success(`${runsCounted(out.length)} taken out of this week.`, {
        duration: 8000,
        action: { label: "Undo", onClick: () => void undoCrowdedRef.current() },
      });
      close(false);
    } catch (err) {
      logger.error("[adjustWeek] crowded-week apply failed", err);
      toast.error("Couldn’t change this week. Try again.");
    } finally {
      pendingRef.current = false;
      setApplying(false);
    }
  };

  // The week as it stands once a change has landed, renders after the tap.
  const runsLeftRef = useRef("");
  useEffect(() => {
    runsLeftRef.current = runsLeftOf(runDays, todayKey);
  });

  /** D2: save what was said about something that hurts, or an illness. */
  const savePause = async (change: RunPauseChange) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setApplying(true);
    const runsLeft = runsLeftOf(runDays, todayKey);
    try {
      // A refusal or a failed save has already been said by the writer.
      if (!changeStands(await changeRunPause(change))) return;
      if (change.kind !== "same") {
        // An easier week's marker goes with the week it was made for.
        clearEasedWeekKey(uid);
        track("adjust_week_applied", { action: "changed" });
      }
      // The bone question's answer has more to say, on this sheet.
      if (change.kind === "same" && change.bone !== undefined) return;
      toast.success(
        PAUSE_SAVED[pauseSavedAs(change, pause, runsLeft, runsLeftRef.current)]
      );
      close(false);
      onRunPauseChanged?.(change);
    } catch (err) {
      logger.error("[adjustWeek] run change failed", err);
      toast.error("Couldn’t change your runs. Try again.");
    } finally {
      pendingRef.current = false;
      setApplying(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      dismissible={!busy}
      onOpenChange={(o) => {
        if (!o) close(true);
      }}
      title="Adjust this week"
      description={
        pause || step.kind === "pause"
          ? hasRace
            ? "Your race date stays put. Your plan is kept for when you’re back."
            : "Your plan is kept for when you’re back."
          : hasRace
            ? "Your race date stays put. This only shapes the week."
            : "This only shapes the week."
      }
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-3 space-y-2">
        {busy && (
          <p role="status" className="text-sm text-muted-foreground">
            {undoing ? "Restoring your week…" : "Saving changes…"}
          </p>
        )}
        {step.kind === "pause" && (
          <RunPauseAsk
            reason={step.reason}
            current={pause?.kind ?? null}
            busy={busy}
            onBack={() => setStep({ kind: "intent" })}
            onSave={(kind) => void savePause({ kind: "pause", pause: kind })}
          />
        )}

        {step.kind === "intent" && pause && (
          <RunPauseStatus
            pause={pause}
            todayKey={todayKey}
            busy={busy}
            onChange={(change) => void savePause(change)}
            onWorse={() =>
              setStep({ kind: "pause", reason: pauseReasonOf(pause) })
            }
          />
        )}

        {step.kind === "intent" && !pause && (
          <>
            {/* The durable path back.

                An easier week used to be undoable for eight seconds and
                then never again — the toast held the only record of what
                the runs had been. The snapshot now lives on the document,
                so this row stands for the rest of the week and is the
                first thing an athlete sees on the surface they eased from.

                Rendered ABOVE the intents on purpose: once a week is
                already eased, "make it easier" is rarely what someone came
                back for, and the row also answers "did that actually
                apply?" without making them count their runs. */}
            {easedThisWeek && (
              <div className="rounded-xl bg-running/[0.08] px-4 py-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Feather
                    className="size-4 text-running shrink-0"
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-foreground">
                    This week is already eased
                  </span>
                </div>
                <p className="text-micro text-muted-foreground">
                  Feeling better? Put this week’s runs back the way they were.
                </p>
                <Button
                  variant="sport-tinted"
                  fullWidth
                  loading={undoing}
                  aria-label="Undo easier week"
                  disabled={busy}
                  onClick={() => void undoEase()}
                >
                  Undo easier week
                </Button>
              </div>
            )}
            {cutRuns > 0 && (
              <div className="rounded-xl bg-running/[0.08] px-4 py-3 space-y-2">
                <div className="flex items-center gap-2">
                  <CalendarMinus
                    className="size-4 text-running shrink-0"
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold text-foreground">
                    {`${runsCounted(cutRuns)} out of this week`}
                  </span>
                </div>
                <p className="text-micro text-muted-foreground">
                  {cutRuns === 1
                    ? "More time after all? It goes back on its own day."
                    : "More time after all? They go back on their own days."}
                </p>
                <Button
                  variant="sport-tinted"
                  fullWidth
                  loading={undoing}
                  aria-label={
                    cutRuns === 1 ? "Put the run back" : "Put the runs back"
                  }
                  disabled={busy}
                  onClick={() => void undoCrowded()}
                >
                  {cutRuns === 1 ? "Put the run back" : "Put the runs back"}
                </Button>
              </div>
            )}
            {PAUSE_ROWS.map((reason) => (
              <ChoiceRow
                key={reason}
                label={PAUSE_REASONS[reason].label}
                hint={PAUSE_REASONS[reason].hint}
                disabled={busy}
                onClick={() => setStep({ kind: "pause", reason })}
              />
            ))}
            {INTENTS.filter((i) =>
              i.id === "crowded" ? canCut : !easedThisWeek && !runWalks
            ).map((i) => (
              <ChoiceRow
                key={i.id}
                label={i.label}
                hint={i.hint}
                disabled={busy}
                onClick={() => pickIntent(i.id)}
              />
            ))}
          </>
        )}

        {step.kind === "preview-easier" && (
          <>
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Feather className="size-4 text-running" aria-hidden="true" />
              Easier week preview
            </div>
            {step.swaps.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nothing left to ease. The rest of this week is easy running or
                done.
              </p>
            ) : (
              <ul className="space-y-2">
                {step.swaps.map((s) => (
                  <li
                    key={String(s.key)}
                    className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2 text-sm chip-edge"
                  >
                    <span className="text-muted-foreground line-through">
                      {runTemplateName(s.fromName, unit)}
                    </span>
                    <ArrowRight
                      className="size-3.5 text-muted-foreground shrink-0"
                      aria-hidden="true"
                    />
                    <span className="font-semibold text-foreground">
                      {runTemplateName(s.toName, unit)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-micro text-muted-foreground">
              Changes this week only. Next week follows your plan as normal.
            </p>
            <div className="flex gap-2 pt-1">
              <Button
                variant="outline"
                fullWidth
                onClick={() => setStep({ kind: "intent" })}
                disabled={busy}
              >
                Back
              </Button>
              {step.swaps.length > 0 && (
                <Button
                  variant="sport"
                  fullWidth
                  loading={applying}
                  aria-label="Ease this week"
                  disabled={busy}
                  onClick={() => void applyEasier(step.intent, step.swaps)}
                >
                  Ease this week
                </Button>
              )}
            </div>
          </>
        )}

        {step.kind === "crowded" && (
          <CrowdedWeekStep
            runDays={runDays}
            todayKey={todayKey}
            context={crowdedWeek}
            weekSchedule={weekSchedule}
            unit={unit}
            busy={busy}
            saving={applying}
            onBack={() => setStep({ kind: "intent" })}
            onSave={(week) => void applyCrowded(week)}
          />
        )}
      </div>
    </BottomSheet>
  );
}
