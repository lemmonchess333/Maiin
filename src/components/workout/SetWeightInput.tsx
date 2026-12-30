import { useState } from "react";
import { kitLoadIn, kitLoadToKg } from "@/features/program/loadSteps";
import { isDecimalTyping, readDecimal } from "@/lib/decimalText";
import type { LiftUnit } from "@/lib/liftLoad";

/**
 * A set's weight box. The set holds kilograms, which can't keep a decimal
 * mark with nothing after it yet ("72,"), so the box shows the text while it
 * is being typed, as long as it still reads as the set's weight: a weight
 * filled in from elsewhere ("Last time") replaces it at once.
 */
export default function SetWeightInput({
  weightKg,
  unit,
  exerciseId,
  onWeight,
  onFocus,
  placeholder,
  disabled,
  className,
  "aria-label": ariaLabel,
}: {
  weightKg: number;
  /** The unit the weight is shown and typed in; `onWeight` gets kg. */
  unit: LiftUnit;
  exerciseId: string;
  onWeight: (kg: number) => void;
  onFocus: () => void;
  placeholder: string;
  disabled: boolean;
  className: string;
  "aria-label": string;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  // Ticking the set turns the box off under the keypad, with no blur.
  if (disabled && typed !== null) setTyped(null);
  const toKg = (text: string) =>
    kitLoadToKg(readDecimal(text) ?? 0, unit, exerciseId);
  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={
        typed !== null && toKg(typed) === weightKg
          ? typed
          : kitLoadIn(weightKg, unit, exerciseId) || ""
      }
      placeholder={placeholder}
      aria-label={ariaLabel}
      onFocus={onFocus}
      onChange={(event) => {
        const text = event.target.value;
        if (!isDecimalTyping(text)) return;
        setTyped(text);
        onWeight(toKg(text));
      }}
      onBlur={() => setTyped(null)}
      disabled={disabled}
      className={className}
    />
  );
}
