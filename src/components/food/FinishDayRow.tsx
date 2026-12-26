import { ChevronRight } from "lucide-react";
import { foodArtKindFor, foodArtUrl } from "@/lib/foodArt";
import { cardClasses } from "@/components/ui/cardClasses";
import { FINISH_LINK, finishCountText } from "@/lib/finishMyDay";

/**
 * The line that opens "What fits": what the row opens, and under it how
 * many of the person's foods it holds. What the day has left is on the
 * wheel above, so it is not said again here. It stands under the diary, so
 * arriving after the page moves no meal (§14ay), and never shows with
 * "Your usual". The whole row is the control, so there is one thing to
 * press and it is 44px or more.
 */
export default function FinishDayRow({
  count,
  foods = [],
  onOpen,
}: {
  /** How many foods the list holds. */
  count: number;
  /** Their names, for the drawings before the words. */
  foods?: readonly string[];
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
          "pressable flex w-full min-h-11 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
      })}
    >
      <span className="min-w-0 grow">
        <span className="block text-base font-semibold">{FINISH_LINK}</span>
        <span className="block text-xs text-muted-foreground">
          {finishCountText(count)}
        </span>
      </span>
      {/* The foods themselves, overlapped: the row is an offer of three
          things to eat, and a line of words did not look like one. */}
      {foods.length > 0 && (
        <span aria-hidden="true" className="flex shrink-0 -space-x-[8px]">
          {foods.slice(0, 3).map((name) => (
            <img
              key={name}
              src={foodArtUrl(foodArtKindFor([name]))}
              alt=""
              decoding="async"
              draggable={false}
              className="pointer-events-none size-[32px] select-none rounded-full bg-muted object-contain p-[3px] ring-2 ring-card"
            />
          ))}
        </span>
      )}
      <ChevronRight
        aria-hidden="true"
        className="size-5 shrink-0 text-muted-foreground"
      />
    </button>
  );
}
