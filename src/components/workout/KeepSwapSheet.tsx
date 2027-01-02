import { SWAP_RUN } from "@/features/program/swapRuns";
import { useState } from "react";
import { m } from "framer-motion";
import { ArrowRight, Check } from "lucide-react";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { cardClasses } from "@/components/ui/cardClasses";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptic } from "@/lib/haptic";
import { SPRING_PLATE } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** One exercise swapped in today, as the question draws it. */
export interface SwapToKeep {
  /** Its place in the session. */
  index: number;
  /** The exercise done today. */
  today: { exerciseId: string; name: string };
  /** The planned lift it stood in for. */
  planned: { exerciseId: string; name: string };
  /** Where it would start in the plan ("28 kg × 8"); empty if not known. */
  startsAt: string;
}

/**
 * The one question Finish asks about today's swaps (Lift4 (11); owner, 26
 * December 2026, DESIGN_DECISIONS §14bd): which of them stay in the plan. It
 * opens with every one ticked. Kept, a swap takes the planned lift's place
 * from the next session, starting from today's sets; not kept, the plan
 * keeps its lift, which today's sets say nothing about.
 *
 * Every way out saves the workout, the close button, the backdrop and
 * putting the app away too (`leaveSwapsForToday` in WorkoutSession): they
 * are "just for today". Closing it used to leave a finished workout unsaved
 * behind the sheet.
 */
export default function KeepSwapSheet({
  open,
  repeated,
  onDay,
  dayName,
  swaps,
  onDecide,
}: {
  open: boolean;
  /** The day as Train names it ("Push A"). */
  dayName: string;
  repeated?: boolean;
  onDay?: string;
  swaps: SwapToKeep[];
  /** The places of the swaps to keep; none keeps the plan as it was. */
  onDecide: (kept: number[], dismissed?: boolean) => void;
}) {
  const [left, setLeft] = useState<readonly number[]>([]);
  const kept = swaps
    .map((swap) => swap.index)
    .filter((index) => !left.includes(index));
  const one = swaps.length === 1 ? swaps[0] : null;
  const count = kept.length;
  const decide = (indexes: number[]) => {
    haptic("medium");
    onDecide(indexes);
  };
  const toggle = (index: number) => {
    haptic("light");
    setLeft((now) =>
      now.includes(index) ? now.filter((i) => i !== index) : [...now, index]
    );
  };
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onDecide([], true);
      }}
      title={
        one
          ? repeated
            ? `Put ${one.today.name} in your plan?`
            : `Keep ${one.today.name} in ${dayName}?`
          : `Which swaps stay in ${dayName}?`
      }
      description="From your next session"
      maxHeight="max-h-[92dvh]"
    >
      <div className="@container min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-[16px] pt-1 pb-1">
        {repeated && one && (
          <p className="text-sm text-muted-foreground">
            {`You’ve done it in place of ${one.planned.name} the last ${SWAP_RUN} times${onDay ? ` on ${onDay}` : ""}. Swapped for the day, it starts where you left it. In your plan, it moves up as you do.`}
          </p>
        )}
        {swaps.map((swap) => (
          <Swap
            key={swap.index}
            swap={swap}
            kept={kept.includes(swap.index)}
            onToggle={one ? undefined : () => toggle(swap.index)}
          />
        ))}
      </div>
      <div className="px-[16px] pt-3 pb-2">
        <Button
          variant="neutral"
          size="lg"
          fullWidth
          onClick={() => decide(kept)}
        >
          {one
            ? repeated
              ? "Change my plan"
              : "Keep it in my plan"
            : count === 0
              ? "Keep original plan"
              : count === swaps.length
                ? `Keep ${count === 2 ? "both" : `all ${count}`} swaps`
                : `Keep ${count} ${count === 1 ? "swap" : "swaps"}`}
        </Button>
        {/* Its room is kept, so the sheet never jumps under a finger. */}
        <Button
          variant="ghost"
          fullWidth
          className={cn(
            "mt-1 text-base text-muted-foreground",
            count === 0 && "invisible"
          )}
          onClick={() => decide([])}
        >
          {repeated ? "Keep my plan" : "Just for today"}
        </Button>
      </div>
    </BottomSheet>
  );
}

/** The lift that was planned, dim, and the one done, lit: the choice is
 *  between the two pictures. In the largest text the names no longer fit
 *  side by side, so they stack, and the planned lift is its name alone. */
function Swap({
  swap,
  kept,
  onToggle,
}: {
  swap: SwapToKeep;
  kept: boolean;
  /** None for the only swap there is, which the buttons decide. */
  onToggle?: () => void;
}) {
  const reduced = useReducedMotion();
  const picked = kept && onToggle !== undefined;
  const { today, planned, startsAt } = swap;
  const starts = (kept || !onToggle) && startsAt;
  const look = cardClasses({
    size: "compact",
    tone: "flat",
    className: cn(
      "relative flex w-full items-start text-center @max-[13em]:flex-col @max-[13em]:items-center transition-[box-shadow,background-color,scale] duration-150",
      picked && "swap-kept"
    ),
  });
  const body = (
    <>
      <span className="flex w-[36%] min-w-0 flex-col items-center @max-[13em]:w-full @max-[13em]:px-[24px]">
        <span className="flex h-[84px] items-end @max-[13em]:hidden">
          <ExerciseThumb
            exerciseId={planned.exerciseId || planned.name}
            className="h-[70px] w-[88px] max-w-full rounded-none opacity-60 dark:opacity-40"
          />
        </span>
        <span className="mt-2 max-w-full text-sm leading-tight break-words text-muted-foreground @max-[13em]:mt-0">
          {planned.name}
        </span>
      </span>
      <ArrowRight
        aria-hidden="true"
        className="mt-[42px] size-[20px] shrink-0 text-muted-foreground @max-[13em]:my-[8px] @max-[13em]:rotate-90"
      />
      <span className="flex min-w-0 flex-1 flex-col items-center @max-[13em]:w-full">
        <ExerciseThumb
          exerciseId={today.exerciseId || today.name}
          className="h-[84px] w-[118px] max-w-full rounded-none"
        />
        <span className="mt-2 max-w-full text-base leading-tight font-bold break-words">
          {today.name}
        </span>
        {(starts || onToggle) && (
          <span
            className={cn(
              "mt-0.5 text-sm leading-tight font-medium",
              picked ? "swap-kept-ink" : "text-muted-foreground"
            )}
          >
            <InlineNumerals>
              {starts
                ? `Starts at ${startsAt}`
                : kept
                  ? "From today’s sets"
                  : "Today only"}
            </InlineNumerals>
          </span>
        )}
      </span>
    </>
  );
  if (!onToggle) return <div className={look}>{body}</div>;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={kept}
      aria-label={`Keep ${today.name} in place of ${planned.name}${startsAt ? `, starting at ${startsAt}` : ""}`}
      onClick={onToggle}
      className={cn(
        look,
        "active:scale-[0.985] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      )}
    >
      {body}
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-3 right-3 flex size-[26px] items-center justify-center rounded-full border-2",
          kept ? "border-transparent" : "border-muted-foreground/60"
        )}
      >
        <m.span
          initial={false}
          animate={{ scale: kept ? 1 : 0 }}
          transition={reduced ? { duration: 0 } : SPRING_PLATE}
          className="absolute -inset-[2px] flex items-center justify-center rounded-full bg-lifting text-background"
        >
          <Check className="size-[15px]" strokeWidth={3} />
        </m.span>
      </span>
    </button>
  );
}
