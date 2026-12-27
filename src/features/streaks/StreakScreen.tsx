import { usePresence } from "framer-motion";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Trophy, X } from "lucide-react";
import {
  FoodIcon,
  LiftIcon,
  RunIcon,
  StreakIcon,
} from "@/components/icons/TroposIcons";
import { LineBar } from "@/components/LoadingSkeleton";
import { Button } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { IconButton } from "@/components/ui/IconButton";
import OverlayScreen from "@/components/ui/OverlayScreen";
import TintedIcon, { type TintedIconProps } from "@/components/ui/TintedIcon";
import { PRESS_CARD } from "@/components/ui/buttonClasses";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { haptic } from "@/lib/haptic";
import { dataColour } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { formatWeekdayDayMonth } from "@/utils/formatters";
import { parseLocalDate } from "@/lib/dateHelpers";
import { BADGE_ART, BADGE_ICONS } from "./badges";
import { BadgeHex } from "./BadgeHex";
import { ProgressRing } from "./BadgeProgressRing";
import { nextBadgeLine, streakStanding } from "./streakStanding";
import {
  STREAK_WINDOW_DAYS,
  useStreaks,
  type StreakDayLog,
} from "./useStreaks";
import {
  dayWords,
  earliestStreakMonth,
  monthOf,
  streakDatesLine,
  streakMonth,
  streakReadFrom,
  type StreakCalendarDay,
  type StreakDayState,
} from "./streakCalendar";

/** Monday first, as the app's weeks are (`WEEK_STARTS_ON`). */
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** A row of the month, in px: a day is a 44px target whatever the text. */
const ROW = 44;

/** What the marks are called, under the month and on the chosen day. */
const NAMES: Partial<Record<StreakDayState, string>> = {
  logged: "Logged",
  rest: "Rest day",
  off: "Day off",
  held: "On hold",
};

/** A day's mark in the flame's purple: filled for logged, a solid ring for
 *  the plan's rest, a dashed one for a day off that was covered. A muted
 *  rounded square marks a pause, even without colour. */
function Mark({
  state,
  className,
}: {
  state: StreakDayState;
  className?: string;
}) {
  if (!NAMES[state]) return null;
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      data-mark={state}
      className={cn("absolute", className)}
    >
      {state === "logged" ? (
        <circle cx="20" cy="20" r="20" className="fill-lifting/35" />
      ) : state === "held" ? (
        <rect
          x="3"
          y="3"
          width="34"
          height="34"
          rx="10"
          strokeWidth="2.4"
          className="stroke-muted-foreground"
        />
      ) : (
        <circle
          cx="20"
          cy="20"
          r="18.6"
          className="stroke-lifting"
          strokeWidth={state === "rest" ? 2.4 : 2.6}
          strokeDasharray={state === "off" ? "4.3 4.1" : undefined}
        />
      )}
    </svg>
  );
}

/** What a logged day holds, by name: the workouts, the runs, the meals. */
function Logged({ log }: { log: StreakDayLog }) {
  const items: { name: string; mark: TintedIconProps }[] = [
    ...log.workouts.map((name) => ({
      name,
      mark: { icon: LiftIcon, tone: "lifting" as const },
    })),
    ...log.runs.map((name) => ({
      name,
      mark: { icon: RunIcon, tone: "running" as const },
    })),
  ];
  if (log.meals > 0)
    items.push({
      name: `${log.meals} ${log.meals === 1 ? "meal" : "meals"}`,
      mark: { icon: FoodIcon, tone: "nutrition" },
    });
  return (
    <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5">
      {items.map(({ name, mark }, i) => (
        <li key={i} className="flex min-w-0 items-center gap-2 text-sm">
          <TintedIcon {...mark} size="small" />
          <span className="min-w-0 break-words">{name}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Your streak (Mob1 call 4; a page of its own since the owner's drawing of
 * 26 December 2026, §14bb), opened from Home's flame: the count and the
 * days it runs over, a month of marked days, what the chosen day was, and
 * the way to the badges with how close the next one is.
 *
 * The marks tell a log, planned rest, a covered day off and a pause
 * apart. A tap on a day says which, and what was
 * logged on it, only as far as the streak itself knows; the paragraph of
 * rules went, since each day says its own part. Streak1's register holds:
 * no freezes, shields or tokens, and nothing about a streak at risk. The
 * month goes back as far as the streak reads (`STREAK_WINDOW_DAYS`).
 */
export default function StreakScreen({
  onClose,
  badgesTo,
}: {
  onClose: () => void;
  /** Where "See your badges" goes: the person's own badge collection, on
   *  their profile (`badgeShelfPath`). The screen's host knows whose. */
  badgesTo: string;
}) {
  const {
    currentStreak,
    longestStreak,
    allBadges,
    activeDates,
    bridgedDates: liveBridged,
    restDates: liveRest,
    heldDates: liveHeld,
    loggedOn,
    pickUp,
    pickUpOff,
    loading,
    loadFailed,
    retryLoad,
  } = useStreaks();
  /* The morning after a missed day the streak is unlit, and still the
     number it was: one log today keeps it (`streakPickUp`). */
  const shown = pickUp?.was ?? currentStreak;
  const bridgedDates = pickUpOff?.bridgedDates ?? liveBridged;
  const restDates = pickUpOff?.restDates ?? liveRest;
  const heldDates = pickUpOff?.heldDates ?? liveHeld;
  const known = !loading && !loadFailed;
  const titleId = useId();
  // Closed, it leaves the way it came (Home's `AnimatePresence`).
  const [present, left] = usePresence();
  const monthId = useId();
  const standing = streakStanding(
    shown,
    longestStreak,
    new Set(
      (allBadges ?? []).filter((badge) => badge.earnedAt).map((b) => b.id)
    )
  );
  const todayKey = useLocalDateKey();
  const current = monthOf(todayKey);
  const earliest = earliestStreakMonth(todayKey, STREAK_WINDOW_DAYS);
  /** Months back from this one. */
  const [back, setBack] = useState(0);
  const maxBack =
    (current.getFullYear() - earliest.getFullYear()) * 12 +
    (current.getMonth() - earliest.getMonth());
  const shownBack = Math.min(back, maxBack);
  const month = streakMonth(
    new Date(current.getFullYear(), current.getMonth() - shownBack, 1),
    known ? activeDates : new Set(),
    {
      rest: known ? restDates : [],
      off: known ? bridgedDates : [],
      held: known ? heldDates : [],
    },
    todayKey,
    // Until the streak is read, or when it couldn't be, no day is known.
    known ? streakReadFrom(todayKey, STREAK_WINDOW_DAYS) : todayKey
  );
  const canPick = (day: StreakCalendarDay) =>
    day.isToday || (day.state !== "ahead" && day.state !== "unread");
  /* The day the card is about: today to begin with, and the latest day
     there is in a month gone back to. */
  const [picked, setPicked] = useState<string | null>(null);
  const chosen =
    month.days.find((day) => day.key === picked) ??
    month.days.filter(canPick).at(-1);
  const today = month.days.find((day) => day.isToday);
  const todayKept = today
    ? today.state === "logged" || today.state === "rest"
    : activeDates.has(todayKey) || restDates.includes(todayKey);
  const cells = useRef(new Map<string, HTMLButtonElement>());

  const pick = (day: StreakCalendarDay) => {
    if (day.key === chosen?.key) return;
    haptic("select");
    setPicked(day.key);
  };
  const turn = (to: number) => {
    haptic("light");
    setPicked(null);
    setBack(to);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[
      e.key
    ];
    if (!step || !chosen) return;
    e.preventDefault();
    const next = month.days[chosen.date - 1 + step];
    if (!next || !canPick(next)) return;
    pick(next);
    cells.current.get(next.key)?.focus();
  };

  const dates = streakDatesLine({
    streak: currentStreak,
    todayKept,
    off: bridgedDates,
    held: heldDates,
    todayKey,
  });
  const longest =
    standing.isLongest && shown > 1
      ? "Your longest"
      : standing.longest > shown
        ? `Longest ${standing.longest} ${standing.longest === 1 ? "day" : "days"}`
        : null;
  const words = chosen && dayWords(chosen, currentStreak, pickUp?.will ?? null);
  const marks = (["logged", "rest", "off", "held"] as const).filter((state) =>
    month.days.some((day) => day.state === state)
  );
  const cell = (day: StreakCalendarDay) => {
    const at = month.leadingBlanks + day.date - 1;
    return { col: at % 7, row: Math.floor(at / 7) };
  };
  const badge = standing.next?.badge ?? standing.lastTier?.badge;
  const badgeEarned = standing.next?.earned ?? standing.lastTier?.earned;

  return (
    <OverlayScreen
      labelledBy={titleId}
      onClose={onClose}
      lit
      leaving={!present}
      onLeft={left}
    >
      <div className="relative mx-auto flex min-h-full w-full max-w-md flex-col pt-[calc(var(--safe-top)+8px)] pr-[calc(var(--safe-right)+16px)] pb-[calc(var(--safe-bottom)+16px)] pl-[calc(var(--safe-left)+16px)]">
        <header className="flex min-h-[44px] items-center gap-1">
          <IconButton
            aria-label="Close"
            variant="ghost"
            icon={<X className="size-[24px]" />}
            className="-ml-[10px]"
            onClick={() => {
              haptic("light");
              onClose();
            }}
          />
          <h1 id={titleId} className="min-w-0 text-h3 font-bold">
            Your streak
          </h1>
        </header>

        {loadFailed ? (
          <div role="alert" className="mt-4 space-y-3 text-center">
            <p className="text-base font-semibold">Couldn’t load your streak</p>
            <Button
              variant="secondary"
              onClick={() => {
                haptic("light");
                retryLoad();
              }}
            >
              Try again
            </Button>
          </div>
        ) : loading ? (
          <div
            role="status"
            aria-label="Loading"
            className="mt-3 flex flex-col items-center"
          >
            <div className="flex w-full items-center justify-center gap-3">
              <StreakIcon
                aria-hidden="true"
                className="size-[46px] shrink-0 text-muted-foreground"
              />
              <LineBar thin text="text-display" className="w-28" />
            </div>
            <LineBar thin text="mt-1.5 text-base" className="w-56" />
          </div>
        ) : (
          <div className="mt-3 text-center">
            <p className="flex flex-wrap items-center justify-center gap-x-3">
              <StreakIcon
                aria-hidden="true"
                className={cn(
                  "size-[46px] shrink-0",
                  currentStreak > 0
                    ? "fill-lifting text-lifting-strong"
                    : "text-muted-foreground"
                )}
              />
              {shown > 0 ? (
                <span
                  data-testid="streak-count"
                  className="text-display font-extrabold font-figure tabular-nums"
                >
                  {shown.toLocaleString()}
                  <span className="font-sans text-h3 font-semibold text-muted-foreground">
                    {" "}
                    {shown === 1 ? "day" : "days"}
                  </span>
                </span>
              ) : (
                <span className="text-h1 font-extrabold">Start a streak</span>
              )}
            </p>
            {(dates || longest) && (
              /* Each half whole on its line before either breaks. */
              <p className="mt-1.5 text-base text-muted-foreground">
                {dates && (
                  <span className="inline-block">
                    {dates}
                    {longest && " ·"}
                  </span>
                )}
                {dates && longest && " "}
                {longest && (
                  <span
                    className={cn(
                      "inline-block",
                      standing.isLongest && "font-semibold text-foreground"
                    )}
                  >
                    {longest}
                  </span>
                )}
              </p>
            )}
          </div>
        )}

        <Card
          as="section"
          tone="flat"
          padded={false}
          aria-labelledby={monthId}
          className="mt-5 px-3 pt-2.5 pb-3.5"
        >
          {/* At larger text the month's name takes the row over its two
              arrows, rather than breaking between them. */}
          <div className="@container">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <IconButton
                aria-label="Previous month"
                variant="secondary"
                icon={<ChevronLeft className="size-[20px]" />}
                disabled={shownBack >= maxBack}
                onClick={() => turn(shownBack + 1)}
              />
              <h2
                id={monthId}
                aria-live="polite"
                className="min-w-0 flex-1 text-center text-base font-bold @max-[10em]:order-first @max-[10em]:basis-full"
              >
                {month.title}
              </h2>
              <IconButton
                aria-label="Next month"
                variant="secondary"
                icon={<ChevronRight className="size-[20px]" />}
                disabled={shownBack === 0}
                onClick={() => turn(shownBack - 1)}
              />
            </div>
          </div>
          <div
            aria-hidden="true"
            className="@container mt-2.5 grid grid-cols-7 text-center text-xs text-muted-foreground"
          >
            {WEEKDAYS.map((name) => (
              <span key={name}>
                {name[0]}
                <span className="@max-[17em]:hidden">{name.slice(1)}</span>
              </span>
            ))}
          </div>
          <div className="@container mt-1.5">
            <div className="relative">
              {/* The chosen day: a plain outline that glides to it. */}
              {chosen && known && (
                <span
                  key={month.title}
                  aria-hidden="true"
                  data-testid="chosen-day"
                  className="pointer-events-none absolute top-0 left-0 flex w-[14.2857%] items-center justify-center motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out"
                  style={{
                    height: ROW,
                    transform: `translate(${cell(chosen).col * 100}%, ${cell(chosen).row * ROW}px)`,
                  }}
                >
                  <span className="size-[42px] shrink-0 rounded-full border-2 border-foreground" />
                </span>
              )}
              <ol
                aria-label={month.title}
                className="m-0 grid list-none grid-cols-7 p-0"
              >
                {month.days.map((day, i) => {
                  const plain = !NAMES[day.state];
                  return (
                    <li
                      key={day.key}
                      style={
                        i === 0 && month.leadingBlanks > 0
                          ? { gridColumnStart: month.leadingBlanks + 1 }
                          : undefined
                      }
                    >
                      <button
                        type="button"
                        ref={(el) => {
                          if (el) cells.current.set(day.key, el);
                          else cells.current.delete(day.key);
                        }}
                        disabled={!known || !canPick(day)}
                        tabIndex={day.key === chosen?.key ? 0 : -1}
                        aria-pressed={known && day.key === chosen?.key}
                        aria-current={day.isToday ? "date" : undefined}
                        onClick={() => pick(day)}
                        onKeyDown={onKeyDown}
                        style={{ height: ROW }}
                        className={cn(
                          "relative flex w-full items-center justify-center rounded-lg text-[min(0.9375rem,7.4cqw)] font-semibold font-mono tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                          plain && !day.isToday
                            ? "text-muted-foreground"
                            : "text-foreground"
                        )}
                      >
                        {/* Today is the ink's own disc once the streak holds
                            it, and a soft one until then: open, never a
                            warning. */}
                        {day.isToday && day.state !== "held" ? (
                          <span
                            data-mark={plain ? "today-open" : "today"}
                            className={cn(
                              "absolute size-[33px] rounded-full",
                              plain ? "bg-foreground/15" : "bg-foreground"
                            )}
                          />
                        ) : (
                          <Mark state={day.state} className="size-[33px]" />
                        )}
                        <span
                          aria-hidden="true"
                          className={cn(
                            "relative",
                            day.isToday &&
                              !plain &&
                              day.state !== "held" &&
                              "text-background"
                          )}
                        >
                          {day.date}
                        </span>
                        <span className="sr-only">{day.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
          {known && marks.length > 0 && (
            <ul className="mt-2 flex flex-wrap justify-center gap-x-3.5 gap-y-1.5 text-sm text-muted-foreground">
              {marks.map((state) => (
                <li key={state} className="flex items-center gap-1.5">
                  <span className="relative size-[15px] shrink-0">
                    <Mark state={state} className="inset-0" />
                  </span>
                  {NAMES[state]}
                </li>
              ))}
              {todayKept && today && (
                <li className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="size-[15px] shrink-0 rounded-full bg-foreground"
                  />
                  Today
                </li>
              )}
            </ul>
          )}
        </Card>

        {/* What the chosen day was. As tall for one line as for two, so the
            page stands still from day to day. */}
        {known && chosen && (
          <Card
            as="section"
            tone="flat"
            padded={false}
            aria-live="polite"
            className="mt-3 flex min-h-[100px] flex-col justify-center px-4 py-3"
          >
            <div key={chosen.key} className="part-in">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <h2 className="text-base font-bold">
                  {chosen.isToday && chosen.state === "ahead"
                    ? "Today"
                    : formatWeekdayDayMonth(parseLocalDate(chosen.key))}
                </h2>
                {NAMES[chosen.state] && (
                  <span className="rounded-full bg-lifting/15 px-3 py-1 text-sm font-semibold text-lifting-strong">
                    {NAMES[chosen.state]}
                  </span>
                )}
              </div>
              {words ? (
                <p className="mt-1.5 text-sm text-muted-foreground text-pretty">
                  {words}
                </p>
              ) : (
                <Logged log={loggedOn(chosen.key)} />
              )}
            </div>
          </Card>
        )}

        <div className="@container mt-auto pt-3">
          <Link
            to={badgesTo}
            state={{ from: "home" }}
            onClick={() => {
              haptic("light");
              onClose();
            }}
            className={cn(
              "flex min-h-[66px] items-center gap-3 rounded-2xl bg-muted px-4 py-2 chip-edge focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              PRESS_CARD
            )}
          >
            {known && badge && (
              <span
                aria-hidden="true"
                data-next-tier={badgeEarned ? "earned" : "locked"}
                className="relative flex size-[46px] shrink-0 items-center justify-center @max-[13em]:hidden"
              >
                {/* The streak's own purple, not the tier's metal: gold means
                    a new best and nothing else (`flameTiers.ts`). */}
                {standing.next && !badgeEarned && (
                  <ProgressRing
                    pct={shown / standing.next.days}
                    color={dataColour("lifting")}
                    size={46}
                    strokeWidth={2.5}
                  />
                )}
                <BadgeHex
                  Icon={BADGE_ICONS[badge.lucideIcon] ?? Trophy}
                  tier={badge.tier}
                  earned={!!badgeEarned}
                  size={badgeEarned ? 44 : 33}
                  imageSrc={BADGE_ART[badge.id]}
                />
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold">
                See your badges
              </span>
              {known && (
                <span className="block text-sm text-muted-foreground">
                  {nextBadgeLine(standing, shown)}
                </span>
              )}
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-[18px] shrink-0 text-muted-foreground"
            />
          </Link>
        </div>
      </div>
    </OverlayScreen>
  );
}
