import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Minus, Plus } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { cardClasses } from "@/components/ui/cardClasses";
import { SECONDARY_ON_CARD_EDGE } from "@/components/ui/buttonClasses";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

const HOLD_INITIAL_DELAY_MS = 350;
const HOLD_REPEAT_MS = 120;
const HOLD_FAST_MS = 65;
const HOLD_FAST_AFTER_TICKS = 6;

/**
 * Press-and-hold repeat with gentle two-stage acceleration (350 ms initial
 * hold → 120 ms repeat → 65 ms after 6 steps). Preserves standard single-tap
 * and keyboard Enter/Space `onClick` while suppressing the trailing click
 * after a hold already stepped.
 */
function useHoldRepeat(onStep: () => void, enabled: boolean) {
  const stepRef = useRef(onStep);
  const enabledRef = useRef(enabled);
  const timerRef = useRef<number | null>(null);
  const didRepeatRef = useRef(false);
  const ticksRef = useRef(0);

  const stop = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    stepRef.current = onStep;
    enabledRef.current = enabled;
    if (!enabled) stop();
  }, [onStep, enabled, stop]);

  useEffect(() => stop, [stop]);

  const onPointerDown = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      if (!enabledRef.current) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      didRepeatRef.current = false;
      ticksRef.current = 0;
      stop();

      const queue = (delayMs: number) => {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          if (!enabledRef.current) return;
          didRepeatRef.current = true;
          ticksRef.current += 1;
          stepRef.current();
          queue(
            ticksRef.current >= HOLD_FAST_AFTER_TICKS
              ? HOLD_FAST_MS
              : HOLD_REPEAT_MS
          );
        }, delayMs);
      };

      queue(HOLD_INITIAL_DELAY_MS);
    },
    [stop]
  );

  const onClick = useCallback(() => {
    stop();
    if (didRepeatRef.current) {
      didRepeatRef.current = false;
      return;
    }
    if (enabledRef.current) stepRef.current();
  }, [stop]);

  return {
    onPointerDown,
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onBlur: stop,
    onClick,
  };
}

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
          "@container relative flex min-w-0 flex-col items-center px-2 pb-3 pt-2.5",
      })}
    >
      <div className="flex min-h-6 items-center gap-1">
        <p className="text-small font-semibold text-muted-foreground">
          {caption}
        </p>
      </div>
      {accessory && <div className="absolute right-1 top-1">{accessory}</div>}
      <input
        type="number"
        inputMode={inputMode}
        value={shown}
        placeholder={placeholder}
        aria-label={inputLabel}
        disabled={disabled}
        onChange={(event) => {
          setTick(null);
          onChange(Number(event.target.value) || 0);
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
