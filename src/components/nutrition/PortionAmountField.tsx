import { useId } from "react";
import { Minus, Plus } from "lucide-react";
import IconButton from "@/components/ui/IconButton";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { haptic } from "@/lib/haptic";
import { stepAmount, type AmountUnit } from "@/lib/mealPortion";

interface Props {
  /** Grams for a food measured by weight, servings for anything else. */
  unit: AmountUnit;
  /** The amount as typed. Held as text so a half-typed "1." stays put. */
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  /** The food the amount is of, when one sheet holds several of these
   *  (the items of one entry): it goes into each control's name, so a
   *  screen reader hears "Grams of Rice" rather than "Grams" three times. */
  itemName?: string;
  /** Usual amounts, one tap each, under the field. */
  presets?: readonly string[];
}

/**
 * The typed portion amount: a field with the unit named under it and a
 * step either side. One control for every sheet that sets how much of a
 * food was eaten, the search result's, the barcode result's and the edit
 * sheet's, so the same food is measured the same way however it arrived.
 * The parent owns the text and reads it with `parseAmount`.
 *
 * The steps, the gaps and the field's width are px, as iOS keeps a
 * stepper's controls one size whatever the text size: in rem, at large
 * text the row outgrew a 320 px sheet. The figure and the unit still grow.
 */
export default function PortionAmountField({
  unit,
  value,
  onChange,
  disabled = false,
  itemName,
  presets,
}: Props) {
  const id = useId();
  const grams = unit === "grams";
  const of = itemName ? ` of ${itemName}` : "";
  return (
    // The unit is under the row, not under the field inside it: there it
    // pushed both steps 12px below the figure they change.
    <div>
      <div className="flex items-center justify-center gap-[16px]">
        <IconButton
          variant="secondary"
          aria-label={`${grams ? "Decrease grams" : "Decrease servings"}${of}`}
          icon={<Minus className="size-[16px]" aria-hidden="true" />}
          onClick={() => {
            haptic("select");
            onChange(stepAmount(value, unit, -1));
          }}
          disabled={disabled}
          className="size-[44px] shrink-0 rounded-full"
        />
        <div className="min-w-0 text-center">
          <label htmlFor={id} className="sr-only">
            {grams ? "Grams" : "Servings"}
            {of}
          </label>
          <input
            id={id}
            type="text"
            inputMode="decimal"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            className="ds-input w-[112px] px-1 py-0 text-center text-2xl font-bold font-figure disabled:opacity-60"
          />
        </div>
        <IconButton
          variant="secondary"
          aria-label={`${grams ? "Increase grams" : "Increase servings"}${of}`}
          icon={<Plus className="size-[16px]" aria-hidden="true" />}
          onClick={() => {
            haptic("select");
            onChange(stepAmount(value, unit, 1));
          }}
          disabled={disabled}
          className="size-[44px] shrink-0 rounded-full"
        />
      </div>
      <p className="mt-0.5 text-center text-sm text-muted-foreground">
        {grams ? "grams" : value.trim() === "1" ? "serving" : "servings"}
      </p>
      {presets && (
        <SegmentedControl
          ariaLabel={`Usual amounts${of}`}
          className="mt-3"
          value={presets.includes(value.trim()) ? value.trim() : null}
          options={presets.map((preset) => ({
            value: preset,
            label: grams ? `${preset}g` : `${preset}×`,
            disabled,
          }))}
          onChange={onChange}
        />
      )}
    </div>
  );
}
