import { useRef, useState } from "react";
import BottomSheet from "@/components/ui/BottomSheet";
import Button from "@/components/ui/Button";
import type { QuickAddItem } from "@/lib/quickAddOrder";
import { scaleQuickMeal } from "@/lib/quickMealEntry";
import {
  FINISH_SOURCE,
  FINISH_TITLE,
  finishGapText,
  finishRowText,
  type FinishGap,
  type FinishSuggestion,
} from "@/lib/finishMyDay";

/**
 * "What fits": up to three of the person's own foods, each at a portion
 * that fits what today has left (`finishMyDay.ts`). Log puts the food in
 * the diary at that portion and closes the sheet; the toast that follows
 * carries Undo, as every one-tap log does.
 */
export default function FinishDaySheet({
  gap,
  suggestions,
  onClose,
  onLog,
}: {
  gap: FinishGap;
  suggestions: readonly FinishSuggestion[];
  onClose: () => void;
  /** Logs the food as scaled; resolves true once it is saved. */
  onLog: (meal: QuickAddItem) => Promise<boolean>;
}) {
  const [logging, setLogging] = useState<string | null>(null);
  const pending = useRef(false);

  const log = async (suggestion: FinishSuggestion) => {
    if (pending.current) return;
    pending.current = true;
    setLogging(suggestion.food.key);
    try {
      const saved = await onLog(
        scaleQuickMeal(suggestion.food, suggestion.portions)
      );
      if (saved) onClose();
    } finally {
      pending.current = false;
      setLogging(null);
    }
  };

  return (
    <BottomSheet
      open
      title={FINISH_TITLE}
      description={`${finishGapText(gap)}. ${FINISH_SOURCE}`}
      dismissible={logging === null}
      onOpenChange={(open) => {
        if (!open && !pending.current) onClose();
      }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-1">
        <ul className="divide-y divide-border">
          {suggestions.map((suggestion) => (
            <li
              key={suggestion.food.key}
              className="flex flex-wrap items-center gap-2 py-3"
            >
              <div className="min-w-0 grow basis-[7em]">
                <p className="text-base font-semibold leading-snug break-words">
                  {suggestion.food.name}
                </p>
                <p className="text-xs leading-tight text-muted-foreground font-mono tabular-nums">
                  {finishRowText(suggestion)}
                </p>
              </div>
              <Button
                variant="nutrition-tinted"
                className="ml-auto"
                disabled={logging !== null}
                loading={logging === suggestion.food.key}
                onClick={() => void log(suggestion)}
              >
                Log
                <span className="sr-only">, {suggestion.food.name}</span>
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </BottomSheet>
  );
}
