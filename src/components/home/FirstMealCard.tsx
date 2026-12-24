import { FoodIcon } from "@/components/icons/TroposIcons";
import { Button } from "@/components/ui/Button";
import SessionHero from "@/components/home/SessionHero";
import { haptic } from "@/lib/haptic";
import { restPhoto } from "@/lib/homePhotos";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";

/**
 * Home's hero for a new person whose first day is a rest day (#972). On a
 * training day the lift or the run is the first thing to do; on a rest day
 * the most useful first step is logging a meal, so the rest day's
 * photograph carries that instead of tomorrow's session. Gated upstream on
 * no meals within the 14-day activation window, so it never nags a settled
 * user.
 */
export default function FirstMealCard({
  navigate,
  todayKey,
  isPro = false,
}: {
  navigate: (p: string) => void;
  /** Local "yyyy-MM-dd": which of the rest day's photographs it is. */
  todayKey: string;
  /** Photo scanning is Pro; Free users are invited to type or scan a barcode
   *  so Day-1 Home never baits a Free user into a paywall. */
  isPro?: boolean;
}) {
  const open = function () {
    haptic();
    trackHomeEvent("home_card_tapped", { card: "first_meal" });
    navigate("/food");
  };
  return (
    <SessionHero
      sport="rest"
      meta={["Today", "Rest day"]}
      title="Log your first meal"
      description={
        isPro ? "Snap a photo or search." : "Type a meal or scan a barcode."
      }
      photo={restPhoto(todayKey)}
      action={
        <Button
          variant="neutral"
          className="pointer-events-auto w-full text-base"
          onClick={open}
        >
          <FoodIcon className="size-4" aria-hidden="true" />
          Log a meal
        </Button>
      }
    />
  );
}
