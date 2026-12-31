import type { ReactNode, Ref } from "react";
import { isDecimalTyping } from "@/lib/decimalText";
import { cn } from "@/lib/utils";

/**
 * A number and its unit, in the app's own field: calories and the macros on
 * the sheets that type them (Quick add, a product, an entry's servings).
 * The unit stands inside the field at its right and the number runs up to
 * it, so the two read as one figure and four fields line up on their units.
 * What is typed goes to the sheet as text, a comma or a point its decimal
 * mark, and is read with `decimalText.ts`.
 */
export default function FigureField({
  id,
  label,
  unit,
  value,
  onChange,
  onBlur,
  ariaLabel,
  large = false,
  placeholder = "0",
  invalid = false,
  describedBy,
  disabled,
  inputRef,
}: {
  id: string;
  label: string;
  /** Left out where the label is the unit ("Servings"). */
  unit?: string;
  value: string;
  onChange: (next: string) => void;
  /** For a figure held to a range once the person has finished typing it. */
  onBlur?: () => void;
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
          type="text"
          inputMode="decimal"
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          value={value}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(e) => {
            const next = e.target.value.trim();
            // A minus gets in, for the sheet to say what it takes instead.
            if (isDecimalTyping(next.replace(/^-/, ""))) onChange(next);
          }}
          onBlur={onBlur}
          className={cn(
            "ds-input text-right placeholder:font-normal disabled:opacity-60",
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

/**
 * Protein, carbs and fat side by side, and one under another where the text
 * is too large for three. A field keeps its unit's room at any size, so in a
 * fixed third at double text it showed "12" for 125. The smallest a field may
 * be is its unit, its insets and four digits.
 */
export function FigureTrio({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,calc(4.25rem+10px)),1fr))] gap-2">
      {children}
    </div>
  );
}
