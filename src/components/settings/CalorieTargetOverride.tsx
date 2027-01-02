import { useRef, useState } from "react";
import type { UpdateProfileResult } from "@/lib/auth";
import { MIN_TARGET_CALORIES } from "@/lib/macroConstants";
import { Button } from "@/components/ui/Button";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

interface Props {
  value?: number;
  calculatedTarget: number;
  /** The target learned from the person's own logs, where that and not the
   *  calculated one is what a blank box gives. */
  learnedTarget?: number;
  onSave: (value: number | undefined) => Promise<UpdateProfileResult>;
}

/** Account-keyed by NutritionSection. Drafts update immediately; persistence
 * happens on blur like the profile fields, never from an abandoned timer. */
export default function CalorieTargetOverride({
  value,
  calculatedTarget,
  learnedTarget,
  onSave,
}: Props) {
  const blankGives = learnedTarget ?? calculatedTarget;
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const revision = useRef(0);
  const rangeMessage = `Enter a calorie target between ${formatCalories(0)} and ${formatCalories(10000)}.`;

  async function save(next: number | undefined) {
    const submitted = ++revision.current;
    if (next === value) {
      setDraft(null);
      return;
    }
    // The profile boundary owns persistence/error feedback. A result from
    // an earlier edit must not erase text entered while that save was pending.
    await onSave(next);
    if (revision.current === submitted) setDraft(null);
  }

  return (
    <div className="mt-3 pt-3 border-t border-border/50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor="tdee-custom-target"
          className="text-sm text-muted-foreground"
        >
          Override daily target (optional)
        </label>
        {!!value && (
          <Button
            variant="secondary"
            className="max-w-full shrink-0 rounded-full px-3 py-1 text-xs"
            onClick={() => void save(undefined)}
          >
            Reset to calculated
          </Button>
        )}
      </div>
      <p
        id="tdee-custom-target-help"
        className="text-xs text-muted-foreground mt-0.5 mb-2"
      >
        Leave blank to use{" "}
        {learnedTarget === undefined ? "calculated" : "your learned"} target of{" "}
        <span className="font-mono tabular-nums">
          {formatCalories(blankGives)}
        </span>{" "}
        {CALORIE_UNIT}.
      </p>
      <input
        id="tdee-custom-target"
        type="number"
        inputMode="numeric"
        min={0}
        max={10000}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          error
            ? "tdee-custom-target-error tdee-custom-target-help"
            : "tdee-custom-target-help"
        }
        value={draft ?? value ?? ""}
        onChange={(e) => {
          revision.current++;
          setDraft(e.target.value);
          setError(null);
        }}
        onBlur={(e) => {
          if (draft === null) return;
          if (!e.target.validity.valid) {
            revision.current++;
            setDraft(null);
            setError(rangeMessage);
            return;
          }
          setError(null);
          const next = draft === "" ? undefined : Number(draft) || undefined;
          void save(next);
        }}
        placeholder={String(blankGives)}
        className="ds-input w-full font-mono tabular-nums"
      />
      {error && (
        <p
          id="tdee-custom-target-error"
          role="alert"
          className="text-xs text-destructive-strong mt-1"
        >
          {error}
        </p>
      )}
      {/* Preserve the owner-approved warning, not clamping, below the
          calculated target floor. The input bounds match profile storage. */}
      {typeof value === "number" &&
        value > 0 &&
        value < MIN_TARGET_CALORIES && (
          <p className="text-micro leading-snug mt-2 text-warning-strong">
            Below the{" "}
            <span className="font-mono tabular-nums">
              {formatCalories(MIN_TARGET_CALORIES)}
            </span>{" "}
            {CALORIE_UNIT} floor Tropos uses everywhere else. Your plan keeps
            this figure. Very low targets make protein and essential fat hard to
            fit.
          </p>
        )}
    </div>
  );
}
