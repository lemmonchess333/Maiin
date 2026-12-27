import { ChevronRight } from "lucide-react";
import { foodArtKindFor, foodArtUrl } from "@/lib/foodArt";
import { FINISH_LINK, finishCountText } from "@/lib/finishMyDay";

/**
 * The line that opens "What fits": a quiet row on the page under the meal
 * input, with the foods themselves small beside it (owner, 26 December 2026,
 * DESIGN_DECISIONS §14bd). What the day has left is on the wheel above, so
 * it is not said again here, and how many foods the list holds is read out.
 * It never shows with "Your usual", which has the same place. The whole row
 * is the control, so there is one thing to press and it is 44px or more.
 */
export default function FinishDayRow({
  count,
  foods = [],
  onOpen,
}: {
  /** How many foods the list holds. */
  count: number;
  /** Their names, for the drawings after the words. */
  foods?: readonly string[];
  onOpen: () => void;
}) {
  /* One picture of each kind: two chicken dishes are one drawing, and it
     twice in a row of three read as a mistake. */
  const kinds = [...new Set(foods.map((name) => foodArtKindFor([name])))];
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-1.5 text-left transition-opacity active:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <span className="min-w-0 grow text-sm font-medium text-foreground/85">
        {FINISH_LINK}
        <span className="sr-only"> {finishCountText(count)}</span>
      </span>
      {/* The foods themselves, overlapped: the row is an offer of things to
          eat, and a line of words did not look like one. */}
      {kinds.length > 0 && (
        <span aria-hidden="true" className="flex shrink-0 -space-x-[8px]">
          {kinds.slice(0, 3).map((kind) => (
            <img
              key={kind}
              src={foodArtUrl(kind)}
              alt=""
              decoding="async"
              draggable={false}
              className="pointer-events-none size-[30px] select-none rounded-full bg-card object-contain p-[3px] ring-2 ring-background"
            />
          ))}
        </span>
      )}
      <ChevronRight
        aria-hidden="true"
        className="size-[18px] shrink-0 text-muted-foreground"
      />
    </button>
  );
}
