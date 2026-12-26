/**
 * The one question Finish asks about today's swaps (Lift4 (11)): keep them
 * in the plan, or not. Kept, each takes the planned lift's place from the
 * next session, starting from today's sets; not kept, the plan keeps its
 * lifts, which today's sets say nothing about. Closing it without an answer
 * saves nothing, and Finish asks again.
 */
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import SectionLabel from "@/components/ui/SectionLabel";
import { ChoiceSheet, type Choice } from "@/components/ui/ChoiceSheet";
import OptionMark from "@/components/ui/OptionMark";
import { optionTile } from "@/components/ui/buttonClasses";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

export interface SwapToKeep {
  /** The exercise done today. */
  today: string;
  todayId: string;
  /** The planned lift it stood in for. */
  planned: string;
  plannedId: string;
}

interface KeepSwapSheetProps {
  open: boolean;
  swaps: SwapToKeep[];
  /** One answer a swap, in the order they were asked about. */
  onDecide: (keep: boolean[]) => Promise<void>;
  onClose: () => void;
}

export default function KeepSwapSheet({
  open,
  swaps,
  onDecide,
  onClose,
}: KeepSwapSheetProps) {
  const one = swaps.length === 1 ? swaps[0] : null;
  // Every swap starts picked, so keeping them all is still one tap.
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const kept = swaps.filter((_, i) => !left.has(i)).length;
  const toggle = (i: number) => {
    haptic("select");
    setLeft((current) => {
      const next = new Set(current);
      if (!next.delete(i)) next.add(i);
      return next;
    });
  };
  const choices: Choice[] = [
    ...(kept > 0
      ? [
          {
            id: "keep",
            label: one
              ? "Keep it in my plan"
              : kept < swaps.length
                ? `Keep ${kept} in my plan`
                : swaps.length === 2
                  ? "Keep both in my plan"
                  : `Keep all ${swaps.length} in my plan`,
            sublabel: "From your next session, starting from today’s sets",
            pendingLabel: "Saving…",
            variant: "primary" as const,
            onSelect: () => onDecide(swaps.map((_, i) => !left.has(i))),
          },
        ]
      : []),
    {
      id: "today",
      label: "Just for today",
      sublabel: one
        ? `Your plan keeps ${one.planned}`
        : "Your plan keeps its lifts",
      pendingLabel: "Saving…",
      variant: "secondary",
      onSelect: () => onDecide(swaps.map(() => false)),
    },
  ];
  const title = one
    ? `Keep ${one.today} in your plan?`
    : "Which swaps stay in your plan?";
  const pair = (swap: SwapToKeep) => (
    <>
      {/* The planned lift, faded, and the one done in its place. */}
      <span className="flex shrink-0 items-center gap-1">
        <ExerciseThumb
          exerciseId={swap.plannedId}
          size="md"
          className="opacity-45"
        />
        <ArrowRight
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <ExerciseThumb exerciseId={swap.todayId} size="lg" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block text-base font-semibold leading-tight text-foreground">
          {swap.today}
        </span>
        <span className="mt-0.5 block text-sm text-muted-foreground">
          Was {swap.planned}
        </span>
      </span>
    </>
  );
  return (
    <ChoiceSheet
      open={open}
      onClose={onClose}
      title={title}
      description="Today’s swaps"
      hideHeader
      choices={choices}
      logTag="keepSwap"
    >
      <div>
        <SectionLabel>{one ? "Today’s swap" : "Today’s swaps"}</SectionLabel>
        <p className="mt-0.5 text-h3 font-semibold text-foreground">{title}</p>
      </div>
      {one ? (
        <div className="flex items-center gap-3 rounded-2xl bg-card p-3 surface-flat">
          {pair(one)}
        </div>
      ) : (
        <div role="group" aria-label="Today’s swaps" className="space-y-2">
          {swaps.map((swap, i) => (
            <button
              key={`${swap.todayId}-${swap.plannedId}`}
              type="button"
              role="checkbox"
              aria-checked={!left.has(i)}
              onClick={() => toggle(i)}
              className={cn(
                "flex w-full items-center gap-3 rounded-2xl p-3 transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                optionTile(!left.has(i), "sheet")
              )}
            >
              {pair(swap)}
              <OptionMark picked={!left.has(i)} />
            </button>
          ))}
        </div>
      )}
    </ChoiceSheet>
  );
}
