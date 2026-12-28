import { useState } from "react";
import { Play, Wind } from "lucide-react";
import BreathingGuide from "@/components/home/BreathingGuide";
import { Button } from "@/components/ui/Button";
import SessionHero from "@/components/home/SessionHero";
import { haptic } from "@/lib/haptic";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";
import { restPhoto } from "@/lib/homePhotos";

/**
 * Home's hero on a rest day (DS4; `SessionHero` draws it).
 *
 * Without it, a rest day showed no lead card at all and users could not
 * tell scheduled rest from a broken programme. It names the day ("Rest
 * day") and, when a session is coming, the session and a way to look at
 * it. An optional guided minute stays separate from the plan and the
 * training week below. A day off for pain or illness has no suggestion.
 *
 * Its photograph is people resting well, laughing or getting their breath
 * back, never an empty room (`src/assets/home/README.md`).
 */
export default function RestDayCard({
  tomorrow = null,
  reason,
  navigate,
  todayKey,
  runsOff = false,
}: {
  /** Tomorrow's session, when there is one: its name and where it opens. */
  tomorrow?: {
    label: string;
    target: string;
    dateKey?: string;
    sport?: "lift" | "run";
  } | null;
  /** What the rest is for, where the plan has something to say of it. */
  reason?: string;
  navigate?: (path: string) => void;
  /** Local "yyyy-MM-dd": which of the rest day's photographs it is. */
  todayKey: string;
  /** Something hurts, or the person is ill, and the plan has taken the runs
   *  off (D2): the card suggests nothing to do. */
  runsOff?: boolean;
}) {
  const [breathing, setBreathing] = useState(false);
  const upcomingDay = tomorrow?.dateKey
    ? formatShortWeekdayDayMonth(parseLocalDate(tomorrow.dateKey))
    : null;
  const tomorrowMark =
    tomorrow?.sport ?? (tomorrow?.target.includes("tab=run") ? "run" : "lift");
  return (
    <>
      <SessionHero
        sport="rest"
        title="Rest day"
        description={
          runsOff
            ? undefined
            : (reason ??
              (tomorrow ? undefined : "A walk or some mobility helps."))
        }
        photo={restPhoto(todayKey)}
        line={
          tomorrow
            ? {
                title: tomorrow.label,
                detail: upcomingDay
                  ? `Next session, ${upcomingDay}`
                  : "Tomorrow",
                mark: tomorrowMark,
              }
            : null
        }
        action={
          (!runsOff || (tomorrow && navigate)) && (
            <div className="space-y-2">
              {!runsOff && (
                <Button
                  variant="secondary"
                  className="pointer-events-auto w-full justify-start gap-3 rounded-2xl px-4 py-3 text-left"
                  onClick={() => {
                    haptic("light");
                    setBreathing(true);
                  }}
                  aria-haspopup="dialog"
                >
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-teal/10 text-teal">
                    <Wind aria-hidden="true" className="size-6" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold">
                      Take a minute
                    </span>
                    <span className="block text-sm font-normal text-muted-foreground">
                      Guided breathing · 1 min
                    </span>
                  </span>
                  <Play aria-hidden="true" className="size-5 shrink-0" />
                </Button>
              )}
              {tomorrow && navigate ? (
                <Button
                  variant="secondary"
                  className="pointer-events-auto w-full text-base"
                  onClick={function () {
                    haptic();
                    trackHomeEvent("home_card_tapped", {
                      card: upcomingDay ? "rest_upcoming" : "rest_tomorrow",
                      action: "details",
                    });
                    navigate(tomorrow.target);
                  }}
                >
                  {upcomingDay ? "See next session" : "See tomorrow"}
                </Button>
              ) : null}
            </div>
          )
        }
      />
      {breathing && !runsOff && (
        <BreathingGuide onClose={() => setBreathing(false)} />
      )}
    </>
  );
}
