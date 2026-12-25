import { useState } from "react";
import { ChevronRight, LayoutGrid, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useEducationCard } from "@/components/EducationLaneProvider";
import { cardClasses } from "@/components/ui/cardClasses";
import { PRESS_CARD } from "@/components/ui/buttonClasses";
import IconButton from "@/components/ui/IconButton";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import { useSettledVisit } from "@/hooks/useSettledVisit";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

/** By the third session the week, the streak and the food a widget shows
 *  have something in them. Sooner, it would offer three empty ones. */
const SESSIONS_FIRST = 3;

/**
 * The widgets, offered once. The iPhone app ships three and no screen
 * named them, so only someone who searches the widget gallery found one.
 * The row opens Settings > Widgets, which draws them and says how to add
 * one; opening it or its cross is the answer, and it does not come back.
 *
 * It waits its turn in the education lane, last: a hint about the screen
 * in front of someone comes before one about their Home Screen. And it waits
 * for the next visit to Home (`useSettledVisit`): the sessions are counted,
 * and the lane picks, once Home is already drawn.
 */
export default function WidgetsRow({ sessions }: { sessions: number }) {
  const { dismissed, dismiss } = useDismissOnce("tropos-widgets-offered");
  const eligible = !dismissed && sessions >= SESSIONS_FIRST;
  const { visible, decided } = useEducationCard({
    id: "widgets",
    priority: 10,
    eligible,
  });
  // The lane's last word, kept while it has none.
  const [turn, setTurn] = useState(visible);
  if (decided && turn !== visible) setTurn(visible);
  const offers = useSettledVisit(eligible && turn);
  if (!offers || !eligible || !turn) return null;
  return (
    <div
      className={cardClasses({
        size: "compact",
        tone: "flat",
        className: "@container flex items-center gap-1",
      })}
    >
      <Link
        to="/settings/widgets"
        onClick={() => {
          haptic("light");
          dismiss();
        }}
        className={cn(
          "flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
          PRESS_CARD
        )}
      >
        <LayoutGrid
          className="size-5 shrink-0 text-muted-foreground @max-[10em]:hidden"
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-muted-foreground">
            Widgets
          </span>
          <span className="block break-words text-sm font-semibold text-foreground">
            Your day on your Home Screen
          </span>
        </span>
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </Link>
      <IconButton
        aria-label="Dismiss widgets"
        icon={<X className="size-4 text-muted-foreground" />}
        onClick={() => {
          haptic("light");
          dismiss();
        }}
        className="-my-1 -mr-2"
      />
    </div>
  );
}
