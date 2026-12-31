import { useId, useRef, useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { RPE_OPTIONS, rpeReserveWords } from "@/features/program/effortCue";
import { haptic } from "@/lib/haptic";
import { decimalPoint } from "@/lib/decimalText";
import { liftUnitLabel, type LiftUnit } from "@/lib/liftLoad";
import { Timer } from "lucide-react";
import { formatClock } from "@/utils/formatters";
import {
  elapsedSecondsSince,
  useElapsedSeconds,
} from "@/hooks/useElapsedSeconds";
import type { LiftRest } from "@/lib/liftRest";
import {
  kitLoadIn,
  kitLoadToKg,
  loadGridFor,
} from "@/features/program/loadSteps";

/** The correction sheet observes the existing timer and owns no pause or
 * dismissal. Its draft is untouched when the countdown reaches zero. */
function EditingRest({ rest }: { rest: LiftRest }) {
  const elapsed = useElapsedSeconds(rest.startedAt);
  const remaining =
    rest.target -
    (rest.pausedAt === undefined
      ? elapsed
      : elapsedSecondsSince(rest.startedAt, rest.pausedAt));
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-lifting/10 px-3 py-1.5 text-sm font-semibold font-mono tabular-nums text-foreground">
      <Timer aria-hidden="true" className="size-4" />
      {remaining <= 0 ? (
        <span role="status">Ready</span>
      ) : (
        <span role="timer" aria-live="off">
          {rest.pausedAt === undefined ? "Rest" : "Paused"} ·{" "}
          {formatClock(remaining)}
        </span>
      )}
    </span>
  );
}

/** The ask-first question (`SetValidationWarn`'s words). */
interface SetQuestion {
  title: string;
  message: string;
  confirmLabel: string;
}

export default function EditSetSheet({
  set,
  setName,
  rest,
  exerciseName,
  smallPlates = false,
  timed,
  unit,
  exerciseId,
  askEffort = false,
  onSave,
  onClose,
  onChangeType,
}: {
  /** The set as logged, its weight in kg. */
  set: { weight: number; reps: number; rpe?: number };
  /** The set as the workout screen names it: "set 2", "warm-up 1". */
  setName: string;
  exerciseName?: string;
  smallPlates?: boolean;
  rest?: LiftRest | null;
  timed: boolean;
  /** The unit the weight is shown and typed in; `onSave` gets kg. */
  unit: LiftUnit;
  /** The lift, for its kit: a kettlebell reads in whole lb (Lift18). */
  exerciseId?: string;
  /** Effort is switched on, and this is a set it is asked of. */
  askEffort?: boolean;
  /** Saves the set, or resolves to a question to ask first: a weight far
   *  past today's plan or the best for these reps (Lift16). Saving again
   *  with `confirmed` logs it. */
  onSave: (
    values: { weight: number; reps: number; rpe?: number },
    confirmed: boolean
  ) => Promise<SetQuestion | undefined>;
  onClose: () => void;
  /** Opens the set's type, so a done set logged as working and meant as a
   *  warm-up is corrected here rather than undone. */
  onChangeType?: () => void;
}) {
  const id = useId();
  const [shownWeight] = useState(() =>
    String(kitLoadIn(set.weight, unit, exerciseId))
  );
  const [weight, setWeight] = useState(shownWeight);
  const [reps, setReps] = useState(String(set.reps));
  const [rpe, setRpe] = useState(set.rpe);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState<SetQuestion | null>(null);
  const pending = useRef(false);
  const [field, setField] = useState<"weight" | "reps">("weight");
  const amount = Number(decimalPoint(field === "weight" ? weight : reps));
  const valid = Number.isFinite(amount) && amount >= 0 && amount <= 10000;
  const grid = loadGridFor(exerciseId, smallPlates, unit);
  const amountKg =
    weight === shownWeight
      ? set.weight
      : kitLoadToKg(valid ? amount : 0, unit, exerciseId);
  const step = (direction: -1 | 1) => {
    const adjusted =
      field === "weight"
        ? kitLoadIn(
            direction === 1 ? grid.above(amountKg) : grid.below(amountKg),
            unit,
            exerciseId
          )
        : Math.max(0, amount + direction);
    const delta = Number(Math.abs(adjusted - amount).toFixed(2));
    const label =
      field === "weight"
        ? liftUnitLabel(unit)
        : timed
          ? "s"
          : delta === 1
            ? "rep"
            : "reps";
    return (
      <Button
        variant="secondary"
        disabled={saving || !valid || delta === 0 || !Number.isFinite(adjusted)}
        className="min-w-11 flex-1 px-2 text-sm font-mono tabular-nums"
        onClick={() => {
          haptic("select");
          if (field === "weight") setWeight(String(adjusted));
          else setReps(String(adjusted));
          setQuestion(null);
          setError(null);
        }}
      >
        {direction === 1 ? "+" : "−"}
        {valid && Number.isFinite(delta) ? delta : "–"} {label}
      </Button>
    );
  };
  const save = async (confirmed: boolean) => {
    if (pending.current) return;
    if (!weight.trim() || !reps.trim()) {
      haptic("error");
      setError("Enter a weight and a rep or time value.");
      return;
    }
    pending.current = true;
    setSaving(true);
    setError(null);
    try {
      const asked = await onSave(
        {
          // Untouched, it keeps the kg it was logged at: a kg set read
          // in lb ("132.3") would otherwise come back 10 g heavier.
          weight:
            weight === shownWeight
              ? set.weight
              : kitLoadToKg(Number(decimalPoint(weight)), unit, exerciseId),
          reps: Number(decimalPoint(reps)),
          ...(rpe === undefined ? {} : { rpe }),
        },
        confirmed
      );
      if (asked) {
        haptic("warning");
        setQuestion(asked);
      } else {
        haptic("success");
        onClose();
      }
    } catch (cause) {
      haptic("error");
      setError(
        cause instanceof Error
          ? cause.message
          : "Couldn’t save your correction. Try again."
      );
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };
  return (
    <BottomSheet
      open
      onOpenChange={(open) => {
        if (!open && !pending.current) onClose();
      }}
      dismissible={!saving}
      title={`Edit ${setName}`}
      description="Correct this set while keeping the rest of your workout."
      className="z-[70]"
      overlayClassName="z-[60]"
    >
      <form
        className="min-h-0 flex-1 overflow-y-auto p-4 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save(false);
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="break-words text-base font-semibold">
            {exerciseName}
          </span>
          {rest && <EditingRest rest={rest} />}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label
            htmlFor={`${id}-weight`}
            className="flex flex-col gap-1.5 text-sm"
          >
            <span>Weight ({liftUnitLabel(unit)})</span>
            <input
              id={`${id}-weight`}
              inputMode="decimal"
              value={weight}
              onFocus={() => setField("weight")}
              onChange={(event) => {
                setWeight(event.target.value);
                setQuestion(null);
              }}
              disabled={saving}
              aria-describedby={error ? `${id}-error` : undefined}
              className="ds-input min-h-16 min-w-0 w-full text-center text-h2 font-extrabold font-figure tabular-nums focus:ring-primary"
            />
          </label>
          <label
            htmlFor={`${id}-reps`}
            className="flex flex-col gap-1.5 text-sm"
          >
            <span>{timed ? "Seconds" : "Reps"}</span>
            <input
              id={`${id}-reps`}
              inputMode="numeric"
              value={reps}
              onFocus={() => setField("reps")}
              onChange={(event) => {
                setReps(event.target.value);
                setQuestion(null);
              }}
              disabled={saving}
              aria-describedby={error ? `${id}-error` : undefined}
              className="ds-input min-h-16 min-w-0 w-full text-center text-h2 font-extrabold font-figure tabular-nums focus:ring-primary"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {step(-1)}
          <span className="text-center text-sm text-muted-foreground">
            Logged {shownWeight} {liftUnitLabel(unit)} × {set.reps}
            {timed ? " s" : ""}
          </span>
          {step(1)}
        </div>
        {askEffort && (
          <div className="space-y-2">
            <div className="flex min-h-[32px] items-center justify-between gap-2 text-sm">
              <span>
                Effort (RPE)
                {rpe !== undefined && (
                  <span className="text-muted-foreground">
                    {" "}
                    · {rpe}, {rpeReserveWords(rpe)}
                  </span>
                )}
              </span>
              {rpe !== undefined && (
                <Button
                  variant="ghost"
                  disabled={saving}
                  className="-my-2 -mr-2 px-2 text-muted-foreground"
                  aria-label="Clear effort"
                  onClick={() => {
                    haptic("soft");
                    setRpe(undefined);
                  }}
                >
                  Clear
                </Button>
              )}
            </div>
            <SegmentedControl
              ariaLabel="Effort (RPE)"
              layout="wrap"
              value={rpe ?? null}
              options={RPE_OPTIONS.map((value) => ({ value, label: value }))}
              disabled={saving}
              onChange={(next) => {
                haptic("select");
                setRpe(next);
              }}
              className="grid grid-cols-5 gap-1.5 [&_button]:min-w-0 [&_button]:px-1"
            />
          </div>
        )}
        {error && (
          <p
            id={`${id}-error`}
            role="alert"
            className="text-sm text-destructive-strong"
          >
            {error}
          </p>
        )}
        {question ? (
          <>
            <div role="alert" className="space-y-1">
              <p className="font-semibold">{question.title}</p>
              <p className="text-sm text-muted-foreground">
                {question.message}
              </p>
            </div>
            <Button fullWidth loading={saving} onClick={() => void save(true)}>
              {question.confirmLabel}
            </Button>
            <Button
              variant="ghost"
              fullWidth
              disabled={saving}
              onClick={() => {
                haptic("light");
                setQuestion(null);
              }}
            >
              Change it
            </Button>
          </>
        ) : (
          <>
            <Button variant="neutral" type="submit" fullWidth loading={saving}>
              Save changes
            </Button>
            {onChangeType && (
              <Button
                variant="secondary"
                fullWidth
                disabled={saving}
                onClick={() => {
                  haptic("light");
                  onChangeType();
                }}
              >
                Change set type
              </Button>
            )}
            <Button
              variant="ghost"
              fullWidth
              disabled={saving}
              onClick={() => {
                haptic("light");
                onClose();
              }}
            >
              Cancel
            </Button>
          </>
        )}
      </form>
    </BottomSheet>
  );
}
