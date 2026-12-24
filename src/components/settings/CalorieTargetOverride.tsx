import { useRef, useState } from "react";
import type { UpdateProfileResult } from "@/lib/auth";
import { MIN_TARGET_CALORIES } from "@/lib/macroConstants";
import { Button } from "@/components/ui/Button";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

interface Props {
  value?: number;
  calculatedTarget: number;
  onSave: (value: number | undefined) => Promise<UpdateProfileResult>;
}

/** Account-keyed by NutritionSection. Drafts update immediately; persistence
 * happens on blur like the profile fields, never from an abandoned timer. */
export default function CalorieTargetOverride({
  value,
  calculatedTarget,
  onSave,
}: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const revision = useRef(0);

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
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor="tdee-custom-target"
          className="text-sm text-muted-foreground"
        >
          Your own daily target (optional)
        </label>
        {!!value && (
          <Button
            variant="secondary"
            className="shrink-0"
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
        Leave it blank to use the plan’s{" "}
        <span>{formatCalories(calculatedTarget)}</span> {CALORIE_UNIT}.
      </p>
      <input
        id="tdee-custom-target"
        type="number"
        inputMode="numeric"
        min={0}
        max={10000}
        aria-describedby="tdee-custom-target-help"
        value={draft ?? value ?? ""}
        onChange={(e) => {
          revision.current++;
          setDraft(e.target.value);
        }}
        onBlur={(e) => {
          if (draft === null) return;
          if (!e.target.validity.valid) {
            revision.current++;
            setDraft(null);
            return;
          }
          const next = draft === "" ? undefined : Number(draft) || undefined;
          void save(next);
        }}
        placeholder={String(calculatedTarget)}
        className="ds-input w-full"
      />
      {/* Preserve the owner-approved warning, not clamping, below the
          calculated target floor. The input bounds match profile storage. */}
      {typeof value === "number" &&
        value > 0 &&
        value < MIN_TARGET_CALORIES && (
          <p className="text-xs mt-2 text-warning-strong">
            Below the <span>{formatCalories(MIN_TARGET_CALORIES)}</span>{" "}
            {CALORIE_UNIT} floor Tropos uses everywhere else. Your plan keeps
            this figure. Very low targets make protein and essential fat hard to
            fit.
          </p>
        )}
    </div>
  );
}
