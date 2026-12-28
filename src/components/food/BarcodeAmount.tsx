import { useRef, useState } from "react";
import PortionAmountField from "@/components/nutrition/PortionAmountField";
import Button from "@/components/ui/Button";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptic } from "@/lib/haptic";
import { DURATION_SLOW, EASE_OUT_CSS } from "@/lib/motion";
import type { AmountUnit } from "@/lib/mealPortion";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

const PIXELS_PER_GRAM = 5;

/** A short moving window of marks. Its labels and the field use the same
 * amount. Zero is an empty choice, never a quantity we can save. */
function GramRuler({
  amount,
  set,
  disabled,
}: {
  amount: number | null;
  set: (grams: string) => void;
  disabled: boolean;
}) {
  const start = useRef<{ x: number; grams: number; id: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const reduced = useReducedMotion();
  const grams = amount ?? 0;
  const first = Math.max(0, Math.floor(grams / 10) * 10 - 70);
  const finish = () => {
    start.current = null;
    setDragging(false);
  };
  const change = (value: number) =>
    set(String(Math.min(5000, Math.max(1, value))));
  return (
    <div
      data-vaul-no-drag=""
      className="relative h-16 touch-pan-y select-none overflow-hidden rounded-xl bg-muted/60 text-foreground focus-visible:ring-2 focus-visible:ring-primary"
      role="slider"
      aria-label="Portion in grams"
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      aria-valuemin={0}
      aria-valuemax={5000}
      aria-valuenow={grams}
      aria-valuetext={grams ? grams + " g" : "Choose a weight"}
      onKeyDown={(event) => {
        if (disabled) return;
        const next: Record<string, number> = {
          ArrowRight: grams + 1,
          ArrowUp: grams + 1,
          ArrowLeft: grams - 1,
          ArrowDown: grams - 1,
          Home: 1,
          End: 5000,
          PageUp: grams + 10,
          PageDown: grams - 10,
        };
        if (!Object.hasOwn(next, event.key)) return;
        event.preventDefault();
        change(next[event.key]);
      }}
      onPointerDown={(event) => {
        if (disabled || start.current || event.button !== 0) return;
        // Vaul captures the event target, which can be a tick that disappears
        // as the ruler scrolls. The stable slider must own this drag.
        event.stopPropagation();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        start.current = { x: event.clientX, grams, id: event.pointerId };
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const drag = start.current;
        if (disabled || !drag || drag.id !== event.pointerId) return;
        const moved = Math.round((drag.x - event.clientX) / PIXELS_PER_GRAM);
        if (moved || drag.grams) change(drag.grams + moved);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
    >
      <div
        aria-hidden="true"
        className="absolute left-1/2 top-2"
        style={{
          transform: "translateX(" + -grams * PIXELS_PER_GRAM + "px)",
          transition:
            reduced || dragging
              ? "none"
              : "transform " + DURATION_SLOW + "s " + EASE_OUT_CSS,
        }}
      >
        {Array.from({ length: 15 }, (_, index) => first + index * 10)
          .filter((v) => v <= 5000)
          .map((v) => (
            <span
              key={v}
              className="absolute top-0 flex w-[50px] items-start"
              style={{ left: v * PIXELS_PER_GRAM }}
            >
              <span className="absolute top-6 -translate-x-1/2 font-mono text-caption tabular-nums">
                {v}
              </span>
              {Array.from({ length: v === 5000 ? 1 : 10 }, (_, i) => (
                <span
                  key={i}
                  className="w-[5px] border-l border-foreground/45"
                  style={{ height: i === 0 ? 20 : i === 5 ? 14 : 8 }}
                />
              ))}
            </span>
          ))}
      </div>
      <span
        aria-hidden="true"
        className="absolute left-1/2 top-0 h-8 w-1 -translate-x-1/2 rounded-full bg-nutrition-fill"
      />
    </div>
  );
}

export default function BarcodeAmount({
  value,
  amount,
  unit,
  onChange,
  disabled,
  calories,
  label,
}: {
  value: string;
  amount: number | null;
  unit: AmountUnit;
  onChange: (next: string) => void;
  disabled: boolean;
  calories: number;
  label: string;
}) {
  const grams = unit === "grams";
  return (
    <div className="space-y-3">
      <p className="text-center text-sm text-muted-foreground">
        Label · {formatCalories(calories)} {CALORIE_UNIT} per{" "}
        {grams ? "100 g" : label}
      </p>
      <PortionAmountField
        unit={unit}
        value={value}
        onChange={onChange}
        disabled={disabled}
        emptyStep={grams ? 10 : undefined}
      />
      {grams && (
        <GramRuler amount={amount} set={onChange} disabled={disabled} />
      )}
      <div className="flex flex-wrap justify-center gap-2">
        {(grams ? [15, 30, 45, 100] : [0.5, 1, 1.5, 2]).map((n) => (
          <Button
            key={n}
            variant={amount === n ? "nutrition" : "secondary"}
            aria-pressed={amount === n}
            className="min-w-[48px] rounded-full px-3 font-mono tabular-nums"
            disabled={disabled}
            onClick={() => {
              haptic("select");
              onChange(String(n));
            }}
          >
            {n}
            {grams ? " g" : "×"}
          </Button>
        ))}
      </div>
      {amount === null && (
        <p role="status" className="text-center text-sm text-muted-foreground">
          {grams
            ? "Choose a portion from 1 to 5,000 whole grams."
            : "Enter a serving amount greater than zero."}
        </p>
      )}
    </div>
  );
}
