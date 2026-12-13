import {
  useCallback,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Minus, Plus } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { cardClasses } from "@/components/ui/cardClasses";
import { SECONDARY_ON_CARD_EDGE } from "@/components/ui/buttonClasses";
import { useHoldRepeat } from "@/hooks/useHoldRepeat";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

/**
 * One figure of the set in hand, weight or reps, as the screen's largest
 * number (owner, 5 December 2026): the figure itself is the field, typed
 * into with the number pad, and a step down and up sit under it, a plate
 * or a rep at a time (tap once, or press and hold to sweep). The card is
 * the workout's raised card, the set in hand (§14o's one hero a screen);
 * its two copies sit side by side.
 *
 * The figure is drawn in the display register and sized to its card, not
 * to the text size, so "137.5" fits a 320 px phone at double text: its
 * size follows the card's width (`ds-display-stepper`, container units)
 * and the characters it holds.
 */
export default function LoadStepper({
  caption,
  unit,
  value,
  placeholder,
  inputLabel,
  inputMode,
  lessLabel,
  moreLabel,
  disabled,
  canLess = true,
  onChange,
  onLess,
  onMore,
  accessory,
}: {
  /** "Weight", "Reps", "Seconds". */
  caption: string;
  /** Under the figure: "kg", "reps", "s". */
  unit: string;
  /** The figure in the lifter's unit; 0 shows the placeholder. */
  value: number;
  placeholder?: string;
  /** The field's name: "Set 2 weight". */
  inputLabel: string;
  inputMode: "decimal" | "numeric";
  lessLabel: string;
  moreLabel: string;
  disabled: boolean;
  canLess?: boolean;
  onChange: (value: number) => void;
  onLess: () => void;
  onMore: () => void;
  /** A control beside the caption: the plate calculator on a barbell. */
  accessory?: ReactNode;
}) {
  const [tick, setTick] = useState<{
    dir: "up" | "down";
    seq: number;
  } | null>(null);

  const stepLess = useCallback(() => {
    haptic("select");
    setTick((prev) => ({ dir: "down", seq: (prev?.seq ?? 0) + 1 }));
    onLess();
  }, [onLess]);

  const stepMore = useCallback(() => {
    haptic("select");
    setTick((prev) => ({ dir: "up", seq: (prev?.seq ?? 0) + 1 }));
    onMore();
  }, [onMore]);

  const lessHold = useHoldRepeat(stepLess, !disabled && canLess);
  const moreHold = useHoldRepeat(stepMore, !disabled);

  const tickClass =
    tick === null
      ? undefined
      : tick.dir === "up"
        ? tick.seq % 2 === 0
          ? "ds-stepper-tick-up-a"
          : "ds-stepper-tick-up-b"
        : tick.seq % 2 === 0
          ? "ds-stepper-tick-down-a"
          : "ds-stepper-tick-down-b";

  const shown = value ? String(value) : "";
  const chars = Math.max(2, (shown || placeholder || "").length);
  return (
    <div
      className={cardClasses({
        size: "compact",
        padded: false,
        className:
          "@container relative flex min-w-0 flex-col items-center px-2 pb-2.5 pt-1.5",
      })}
    >
      {accessory ? (
        <div className="grid w-full min-h-8 grid-cols-[44px_minmax(0,1fr)_44px] @max-[10rem]:grid-cols-[minmax(0,1fr)_auto] items-center">
          <span aria-hidden="true" className="@max-[10rem]:hidden" />
          <p className="text-center @max-[10rem]:text-left text-small font-semibold text-muted-foreground">
            {caption}
          </p>
          <div className="-my-1.5 flex justify-end">{accessory}</div>
        </div>
      ) : (
        <div className="flex w-full min-h-8 items-center justify-center">
          <p className="text-center text-small font-semibold text-muted-foreground">
            {caption}
          </p>
        </div>
      )}
      <input
        type="number"
        step="any"
        inputMode={inputMode}
        value={shown}
        placeholder={placeholder}
        aria-label={inputLabel}
        disabled={disabled}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === "ArrowUp") {
            event.preventDefault();
            stepMore();
          } else if (event.key === "ArrowDown" && canLess) {
            event.preventDefault();
            stepLess();
          }
        }}
        onChange={(event) => {
          setTick(null);
          const raw = event.target.value;
          if (raw === "") {
            onChange(0);
            return;
          }
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) onChange(parsed);
        }}
        style={{ "--chars": chars } as CSSProperties}
        className={cn(
          "ds-display-figure ds-display-stepper w-full rounded-xl bg-transparent text-center text-foreground placeholder:text-muted-foreground",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
          "disabled:opacity-100! disabled:[-webkit-text-fill-color:currentColor]",
          "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
          tickClass
        )}
      />
      <p className="text-small text-muted-foreground">{unit}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2.5">
        <IconButton
          variant="secondary"
          className={SECONDARY_ON_CARD_EDGE}
          aria-label={lessLabel}
          disabled={disabled || !canLess}
          {...lessHold}
          icon={<Minus className="size-5" />}
        />
        <IconButton
          variant="secondary"
          className={SECONDARY_ON_CARD_EDGE}
          aria-label={moreLabel}
          disabled={disabled}
          {...moreHold}
          icon={<Plus className="size-5" />}
        />
      </div>
    </div>
  );
}
