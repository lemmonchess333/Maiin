import { Button } from "@/components/ui/Button";
import SessionHero from "@/components/home/SessionHero";
import { haptic } from "@/lib/haptic";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";
import { runPoseUrl } from "@/lib/runPoses";
import { RUN_POSE_CUTOUTS } from "@/lib/runPoses.data";
import type { HeroWeek } from "@/lib/homeHero";

/**
 * Home's hero on a rest day (DS4; `SessionHero` draws it).
 *
 * Without it, a rest day showed no lead card at all and users could not
 * tell scheduled rest from a broken programme. It names the day ("Rest
 * day"), offers the one suggestion that fits a rest day, and, when a
 * session is coming, names it with a way to look at it. There is no
 * Start: rest days have nothing to begin, and a hero with a dead button
 * would say otherwise.
 *
 * Its picture is the suggestion drawn: the canonical athlete on an easy
 * walk (`rest-walk`, DS4 §14m rules 24 and 26), with one soft highlight,
 * because a rest day is calm, not a reward.
 *
 * With the week (owner, 28 November 2026), the hero leads with it: the
 * sessions done of those planned and the next session with its day, the
 * day's name a label over them and the walker smaller beside them; the
 * next session is then the week's line, not a line of its own.
 */
export default function RestDayCard({
  tomorrow = null,
  navigate,
  week = null,
}: {
  /** Tomorrow's session, when there is one: its name and where it opens. */
  tomorrow?: {
    label: string;
    target: string;
    dateKey?: string;
    sport?: "lift" | "run";
  } | null;
  navigate?: (path: string) => void;
  /** The week the hero leads with (`heroWeek`). */
  week?: HeroWeek | null;
}) {
  const upcomingDay = tomorrow?.dateKey
    ? formatShortWeekdayDayMonth(parseLocalDate(tomorrow.dateKey))
    : null;
  const tomorrowMark =
    tomorrow?.sport ?? (tomorrow?.target.includes("tab=run") ? "run" : "lift");
  return (
    <SessionHero
      sport="rest"
      title="Rest day"
      description="A walk or some mobility helps."
      picture={{
        src: runPoseUrl("rest-walk"),
        className: "exercise-drawing",
        width: RUN_POSE_CUTOUTS["rest-walk"].width,
        height: RUN_POSE_CUTOUTS["rest-walk"].height,
      }}
      week={week}
      line={
        tomorrow && !week
          ? {
              title: tomorrow.label,
              detail: upcomingDay ? `Next session, ${upcomingDay}` : "Tomorrow",
              mark: tomorrowMark,
            }
          : null
      }
      action={
        tomorrow && navigate ? (
          <Button
            variant="secondary"
            className="pointer-events-auto w-full"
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
        ) : null
      }
    />
  );
}
