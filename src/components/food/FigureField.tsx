import type { Ref } from "react";
import { cn } from "@/lib/utils";

/**
 * A number and its unit, in the app's own field: calories and the macros on
 * the sheets that type them (Quick add, a product, an entry's servings).
 * The unit stands inside the field at its right and the number runs up to
 * it, so the two read as one figure and four fields line up on their units.
 */
export default function FigureField({
  id,
  label,
  unit,
  value,
  onChange,
  ariaLabel,
  large = false,
  placeholder = "0",
  invalid = false,
  describedBy,
  disabled,
  inputRef,
  type = "number",
}: {
  id: string;
  label: string;
  /** Left out where the label is the unit ("Servings"). */
  unit?: string;
  value: string;
  onChange: (next: string) => void;
  /** Its name when the label alone is not enough ("Per-serving fat"). */
  ariaLabel?: string;
  /** The one figure the sheet is for: 24px. */
  large?: boolean;
  placeholder?: string;
  /** The field to go back to. Without it a refused Save does not say which
   *  of the four numbers is at fault. */
  invalid?: boolean;
  describedBy?: string;
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  /** `text` where the caller reads a comma as the decimal point. */
  type?: "number" | "text";
}) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="block text-sm text-muted-foreground">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          ref={inputRef}
          type={type}
          inputMode="decimal"
          min={type === "number" ? 0 : undefined}
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            "ds-input text-right placeholder:font-normal [appearance:textfield] disabled:opacity-60 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
            large
              ? cn(
                  "h-16 py-0 text-2xl font-bold",
                  unit && unit.length > 1 ? "pr-[3.9rem]" : "pr-[2.4rem]"
                )
              : !unit
                ? "px-[12px] font-semibold"
                : unit.length > 1
                  ? "pr-[3.1rem] pl-[8px] font-semibold"
                  : "pr-[1.9rem] pl-[8px] font-semibold",
            invalid && "border-destructive"
          )}
        />
        {unit && (
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground",
              large ? "right-[16px] text-base" : "right-[12px] text-sm"
            )}
          >
            {unit}
          </span>
        )}
      </div>
    </div>
  );
}
