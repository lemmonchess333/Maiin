/**
 * The pictures Progress's story is told in (`progressStory.ts` says
 * which): each is the person's own sessions and nothing else. They
 * stand on the flat page, with no card. The body alone has a light behind
 * it, soft and lilac, and only while its muscles are lit (§14bb).
 *
 * Bars and blocks rise once with day one's motion (`dayone-rise`:
 * transform and opacity, still under Reduce Motion).
 */
import type { CSSProperties } from "react";
import MuscleFigures from "@/components/muscles/MuscleFigures";
import type { AnatomyMuscleState } from "@/components/workout/AnatomyFigure";
import {
  distanceIn,
  distanceUnitLabel,
  paceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import { parseLocalDate } from "@/lib/dateHelpers";
import { regionStates, sessionLooks } from "@/lib/muscleMapRegions";
import type { StoryPicture } from "@/lib/progressStory";
import { finishTimeLabel, paceMinSec } from "@/lib/runLabels";
import { cn } from "@/lib/utils";
import { formatDayMonth } from "@/utils/formatters";

type PictureOf<K extends StoryPicture["kind"]> = Extract<
  StoryPicture,
  { kind: K }
>;

const rise = (index: number, of: number): CSSProperties => ({
  // The whole picture is up in about 350 ms, however many pieces it has.
  animationDelay: `${Math.round((index / Math.max(of, 1)) * 350)}ms`,
});

const dayText = (key: string) => formatDayMonth(parseLocalDate(key));

/** The drawing's box. */
const STAGE = "relative h-[208px]";

/** The two ends of a picture's time, under it. */
function Ends({ from, to }: { from: string; to: string }) {
  return (
    <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-xs text-muted-foreground">
      <span>{from}</span>
      <span>{to}</span>
    </div>
  );
}

/** A figure standing over a point of the picture, held inside its edges. */
function Mark({
  at,
  top,
  strong,
  children,
}: {
  /** Across, 0 to 1. */
  at: number;
  top: string;
  strong: boolean;
  children: string;
}) {
  return (
    <span
      className={cn(
        // On the page's own colour, so a dot behind it never strikes
        // through a digit.
        "absolute z-10 whitespace-nowrap rounded bg-background/90 px-1 py-0.5 font-figure text-sm leading-none tabular-nums",
        strong
          ? "font-bold text-running-strong"
          : "font-semibold text-muted-foreground"
      )}
      style={{
        top,
        left: `${at * 100}%`,
        transform: `translateX(-${at * 100}%)`,
      }}
    >
      {children}
    </span>
  );
}

const UNLIT: ReadonlyMap<string, AnatomyMuscleState> = new Map();

/** The body in its own colours, where the lit one will be. */
export function StoryBodyWaiting() {
  return (
    <div aria-hidden="true" className="@container mx-auto max-w-[300px]">
      <MuscleFigures
        regions={UNLIT}
        label=""
        size="hero"
        testIdPrefix="story-body-waiting"
      />
    </div>
  );
}

/** The body, lit where these lifts do their work. */
export function StoryBody({
  picture,
  label,
  arrived = false,
}: {
  picture: PictureOf<"body">;
  label: string;
  /** Taking the unlit body's place: the light comes up over it, so the
   *  body itself never blinks. */
  arrived?: boolean;
}) {
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className={cn("story-light", arrived && "part-in")}
      />
      {arrived && (
        <div className="absolute inset-0">
          <StoryBodyWaiting />
        </div>
      )}
      <div
        className={cn(
          "@container relative mx-auto max-w-[300px]",
          arrived && "part-in"
        )}
      >
        <MuscleFigures
          regions={regionStates(sessionLooks(picture.muscles))}
          label={label}
          size="hero"
          testIdPrefix="story-body"
        />
      </div>
    </div>
  );
}

/** Every session of the last weeks as a block: lifting under running. */
export function StoryWeeks({ picture }: { picture: PictureOf<"weeks"> }) {
  const { weeks } = picture;
  const most = Math.max(1, ...weeks.map((w) => w.lifts + w.runs));
  const first = weeks[0];
  return (
    <div
      role="img"
      aria-label={`Sessions a week, oldest first: ${weeks
        .map((w) => w.lifts + w.runs)
        .join(", ")}`}
    >
      <div
        className="grid items-end gap-x-1.5"
        style={{
          gridTemplateColumns: `repeat(${weeks.length}, 1fr)`,
          // A block is at most 36 px, so a quiet stretch is a low picture
          // and not a tall one with a gap over it.
          height: Math.min(208, most * 40 - 4),
        }}
      >
        {weeks.map((week, i) => (
          <div
            key={week.weekKey}
            className="dayone-rise flex h-full flex-col-reverse gap-1"
            style={rise(i, weeks.length)}
          >
            {week.lifts + week.runs === 0 && (
              <span className="h-1.5 rounded-full bg-muted-foreground/15 dark:bg-muted" />
            )}
            {Array.from({ length: week.lifts + week.runs }, (_, n) => (
              <span
                key={n}
                className={cn(
                  "w-full rounded-md",
                  n < week.lifts ? "bg-lifting" : "bg-running"
                )}
                style={{ height: `calc(${100 / most}% - 4px)` }}
              />
            ))}
          </div>
        ))}
      </div>
      <div aria-hidden="true">
        <Ends from={dayText(first.weekKey)} to="This week" />
      </div>
    </div>
  );
}

/** Runs one after another by distance, the longest in full colour. */
export function StoryDistances({
  picture,
  unit,
}: {
  picture: PictureOf<"distances">;
  unit: DistanceUnit;
}) {
  const { runs } = picture;
  const longest = Math.max(...runs.map((r) => r.metres));
  const at = runs.findIndex((r) => r.metres === longest);
  const label = `${distanceIn(longest, unit).toFixed(1)} ${distanceUnitLabel(unit)}`;
  return (
    <div
      role="img"
      aria-label={`Your last ${runs.length} runs by distance, the longest ${label} on ${dayText(runs[at].date)}`}
    >
      <div className={cn(STAGE, "pt-7")}>
        <Mark at={(at + 0.5) / runs.length} top="0" strong>
          {label}
        </Mark>
        <div className="flex h-full items-end gap-1">
          {runs.map((run, i) => (
            <span
              key={`${run.date}-${i}`}
              className={cn(
                "dayone-rise min-w-0 flex-1 rounded-t-md",
                i === at ? "bg-running" : "bg-running/35"
              )}
              style={{
                height: `${Math.max(3, (run.metres / longest) * 100)}%`,
                ...rise(i, runs.length),
              }}
            />
          ))}
        </div>
      </div>
      <div aria-hidden="true">
        <Ends
          from={dayText(runs[0].date)}
          to={dayText(runs[runs.length - 1].date)}
        />
      </div>
    </div>
  );
}

/**
 * Runs one after another by pace or by time, faster drawn higher. An
 * average before and now is a line through its own runs; with none, the
 * best before and the best now carry their times.
 */
export function StoryTimes({
  picture,
  unit,
}: {
  picture: PictureOf<"times">;
  unit: DistanceUnit;
}) {
  const { points, before, now, measure } = picture;
  const text = (seconds: number) =>
    measure === "pace"
      ? `${paceMinSec(seconds, unit)} ${paceUnitLabel(unit)}`
      : finishTimeLabel(seconds);
  const all = points.map((p) => p.seconds);
  const fast = Math.min(...all);
  const slow = Math.max(...all);
  /** Down the stage, 0.18 to 0.92: a figure fits over the highest. */
  const y = (seconds: number) =>
    0.18 + ((seconds - fast) / Math.max(slow - fast, 1)) * 0.74;
  const x = (i: number) => (i + 0.5) / points.length;
  const split = points.filter((p) => !p.now).length;
  const bestOf = (side: boolean) =>
    points.reduce(
      (best, p, i) =>
        p.now === side && (best < 0 || p.seconds < points[best].seconds)
          ? i
          : best,
      -1
    );
  const marked = before === null ? [bestOf(false), bestOf(true)] : [];
  /** Over the line, or under it where a run's dot is in the way: a figure
   *  is about a quarter of the stage wide and an eighth of it high. */
  const under = (seconds: number, right: boolean) => {
    const crowded = (from: number, to: number) =>
      points.some((p, i) => {
        const across = right ? 1 - x(i) : x(i);
        const down = y(p.seconds) - y(seconds);
        return across < 0.26 && down > from && down < to;
      });
    return crowded(-0.14, -0.01) && !crowded(0.01, 0.15);
  };
  const levels =
    before !== null && now !== null
      ? [
          { from: 0, to: split, seconds: before, now: false },
          { from: split, to: points.length, seconds: now, now: true },
        ]
      : [];
  return (
    <div
      role="img"
      aria-label={
        before !== null && now !== null
          ? `${points.length} easy runs, faster drawn higher: ${text(before)} on average, then ${text(now)}`
          : `Your times, faster drawn higher: best ${text(points[marked[0]].seconds)}, then ${text(points[marked[1]].seconds)}`
      }
    >
      <div className={STAGE}>
        {levels.map((level) => (
          <span key={String(level.now)}>
            <span
              className={cn(
                "absolute h-[3px] rounded-full",
                level.now ? "bg-running" : "bg-muted-foreground/50"
              )}
              style={{
                left: `${(level.from / points.length) * 100}%`,
                width: `${((level.to - level.from) / points.length) * 100}%`,
                top: `${y(level.seconds) * 100}%`,
              }}
            />
            <Mark
              at={level.now ? 1 : 0}
              top={`calc(${y(level.seconds) * 100}% ${under(level.seconds, level.now) ? "+ 0.5rem" : "- 1.5rem"})`}
              strong={level.now}
            >
              {text(level.seconds)}
            </Mark>
          </span>
        ))}
        {points.map((p, i) => (
          <span
            key={`${p.date}-${i}`}
            className={cn(
              "dayone-rise absolute rounded-full",
              marked.includes(i) ? "size-4" : "size-2.5",
              p.now ? "bg-running" : "bg-running/40"
            )}
            style={{
              left: `${x(i) * 100}%`,
              top: `${y(p.seconds) * 100}%`,
              translate: "-50% -50%",
              ...rise(i, points.length),
            }}
          />
        ))}
        {marked.map((i) => (
          <Mark
            key={i}
            at={x(i)}
            top={`calc(${y(points[i].seconds) * 100}% - 2.125rem)`}
            strong={points[i].now}
          >
            {text(points[i].seconds)}
          </Mark>
        ))}
      </div>
      <div aria-hidden="true">
        <Ends
          from={dayText(points[0].date)}
          to={dayText(points[points.length - 1].date)}
        />
      </div>
    </div>
  );
}
