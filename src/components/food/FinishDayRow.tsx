import { ChevronRight } from "lucide-react";
import { cardClasses } from "@/components/ui/cardClasses";
import { FINISH_LINK, finishCountText } from "@/lib/finishMyDay";

/**
 * The line that opens "What fits": what the row opens, and under it how
 * many of the person's foods it holds. What the day has left is on the
 * wheel above, so it is not said again here. It takes the place "Your
 * usual" has under the composer, and the two never show together. The
 * whole row is the control, so there is one thing to press and it is
 * 44px or more.
 */
export default function FinishDayRow({
  count,
  onOpen,
}: {
  /** How many foods the list holds. */
  count: number;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cardClasses({
        size: "compact",
        tone: "flat",
        className:
          "pressable flex w-full min-h-11 items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
      })}
    >
      <span className="min-w-0 grow">
        <span className="block text-base font-semibold leading-snug">
          {FINISH_LINK}
        </span>
        <span className="block text-xs leading-tight text-muted-foreground">
          {finishCountText(count)}
        </span>
      </span>
      <ChevronRight
        aria-hidden="true"
        className="size-5 shrink-0 text-muted-foreground"
      />
    </button>
  );
}
