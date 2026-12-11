import { THEME } from "@/lib/theme";
import { m } from "framer-motion";
import { UtensilsCrossed, Plus } from "lucide-react";
import { haptic } from "@/lib/haptic";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";
import { cardClasses } from "@/components/ui/cardClasses";

/**
 * Cold-start first-action card for a NEW user on a REST day (#972). On
 * training days the framed Lift/Run card is the first-action driver; on a
 * rest day there's no workout to frame, so the most useful first action is
 * logging a meal. Reuses the Lift/Run CTA rhythm (icon square · stacked
 * labels · action pill right), nutrition-orange per the sport-coding system,
 * routing to /food. Gated upstream on meals.length === 0 within the 14-day
 * activation window, so it never nags a settled user.
 */
export default function FirstMealCard({
  navigate,
}: {
  navigate: (p: string) => void;
}) {
  const reducedMotion = useReducedMotion();
  return (
    <m.button
      data-motion-driven
      whileTap={reducedMotion ? undefined : { scale: 0.97 }}
      onClick={function () {
        haptic();
        trackHomeEvent("home_card_tapped", { card: "first_meal" });
        navigate("/food");
      }}
      className={cardClasses({
        tone: "tinted",
        className: "w-full rounded-xl text-left",
      })}
      style={{ backgroundColor: THEME.semantic.nutrition + "14" }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <div
          className="size-[40px] shrink-0 rounded-lg flex items-center justify-center"
          style={{ backgroundColor: THEME.semantic.nutrition + "18" }}
        >
          <UtensilsCrossed className="size-[20px] text-nutrition-strong" />
        </div>
        <div className="flex-1 min-w-0 basis-[10em]">
          {/* The -strong step: the identity orange is a fill, and as 12px
              text on this tint it reads under 3:1. */}
          <p className="text-xs font-semibold mb-0.5 text-nutrition-strong">
            Today · Rest day
          </p>
          <p className="text-sm font-bold text-foreground">
            Log your first meal
          </p>
          <p className="text-micro text-muted-foreground">
            Snap a photo or search
          </p>
        </div>
        {/* The nutrition variant's fill, so the white "Log" clears AA:
            on the identity orange it measured 2.8:1. */}
        <div className="flex shrink-0 items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold shadow-sm bg-nutrition-fill text-white">
          <Plus className="size-3" />
          Log
        </div>
      </div>
    </m.button>
  );
}
