import { Pencil } from "lucide-react";
import { useState } from "react";
import { LiftIcon, RunIcon } from "@/components/icons/TroposIcons";
import Button from "@/components/ui/Button";
import InlineNumerals from "@/components/ui/InlineNumerals";
import {
  DAY_LABELS,
  liftIndexForDayOfWeek,
  type ScheduleDay,
} from "@/lib/scheduleUtils";
import { liftDayNameIn, liftWeekDayNames } from "@/lib/liftDayLabel";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import type {
  WorkoutDay,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { runMinutesLine } from "@/lib/runDose";
import { runTemplateName } from "@/lib/runLabels";
import { formatRepTarget } from "@/features/program/repTarget";
import { parseLocalDate, weekPosition } from "@/lib/dateHelpers";
import { openingDay } from "@/lib/weekPreviewDay";
import { cn } from "@/lib/utils";

// Use the same contrast step on every session, in the key and in its detail.
const SPORT_INK = {
  lift: "text-lifting-strong",
  run: "text-running-strong",
};

/**
 * A day of the plan just made, as the trial offer and Progress draw a first
 * week (`DayOneWeek`): each session an outlined bar in its sport's colour,
 * a day with both split between them, a rest day the bare track. They rise
 * from Monday on, 50 ms apart.
 */
function DayBars({
  type,
  index,
}: {
  type: ScheduleDay["type"];
  index: number;
}) {
  const bars = [
    (type === "lift" || type === "both") && {
      Icon: LiftIcon,
      tint: cn("border-lifting/45 bg-lifting/10", SPORT_INK.lift),
    },
    (type === "run" || type === "both") && {
      Icon: RunIcon,
      tint: cn("border-running/45 bg-running/10", SPORT_INK.run),
    },
  ].filter((bar) => bar !== false);
  return (
    <span
      className="flex h-[48px] w-full flex-col justify-end gap-[3px]"
      aria-hidden="true"
    >
      {bars.length === 0 && (
        <span className="h-[6px] w-full rounded-full bg-track" />
      )}
      {bars.map(({ Icon, tint }) => (
        <span
          key={tint}
          className={cn(
            "dayone-rise flex min-h-0 w-full flex-1 items-center justify-center rounded-md border-2",
            tint
          )}
          style={{ animationDelay: `${100 + index * 50}ms` }}
        >
          <Icon className="size-[14px] shrink-0" />
        </span>
      ))}
    </span>
  );
}

/**
 * A day of the draft: a capsule in its session's own fill, a day with both
 * half and half, a rest day the quiet one (§14az), so the week's rhythm
 * reads before any of its letters. Tapping one opens it below; moving a
 * day is the question before this.
 */
const CAPSULE: Record<ScheduleDay["type"], string> = {
  lift: "bg-lifting-fill text-white hover:bg-lifting-fill",
  run: "bg-running-fill text-white hover:bg-running-fill",
  both: "bg-[linear-gradient(180deg,hsl(var(--lifting-fill))_50%,hsl(var(--running-fill))_50%)] text-white hover:text-white",
  rest: "bg-muted text-muted-foreground hover:bg-muted",
};

export default function WeekPreview({
  schedule,
  workouts = [],
  runDays = [],
  draft = false,
  compact = false,
  onEdit,
  freeRunning = false,
  easyPaceSPerKm = null,
  intervalPaceSPerKm = null,
  unit,
}: {
  schedule: ScheduleDay[];
  workouts?: WorkoutDay[];
  runDays?: ScheduledRunDay[];
  draft?: boolean;
  compact?: boolean;
  onEdit?: () => void;
  freeRunning?: boolean;
  /** A confirmed easy pace, for a long run's minutes (Run21 (5)). */
  easyPaceSPerKm?: number | null;
  /** The confirmed interval pace (`plannedIntervalPaceSPerKm`): an interval
   *  session's minutes at it. */
  intervalPaceSPerKm?: number | null;
  /** The reader's unit, for a long run's name. Required, so that no week is
   *  drawn in kilometres because nobody passed it. */
  unit: DistanceUnit;
}) {
  // `schedule` arrives in getDay() order (Sunday first). The week the
  // user is shown starts where every other week in the app starts
  // (`WEEK_STARTS_ON`) — Home's strip flipped to Monday and this preview
  // was left reading Sun … Sat beside it. Order, never renumber: `day`
  // stays the getDay() index the split indexer and the run days key on.
  const orderedDays = [...schedule].sort(
    (a, b) => weekPosition(a.day) - weekPosition(b.day)
  );
  const [selected, setSelected] = useState<number | null>(() =>
    compact ? null : openingDay(schedule, workouts, runDays)
  );
  const detail = schedule.find((day) => day.day === selected);
  const lifts = schedule.filter(
    (day) => day.type === "lift" || day.type === "both"
  ).length;
  const runs = schedule.filter(
    (day) => day.type === "run" || day.type === "both"
  ).length;
  // A free-running-only week has open days, not seven prescribed rest days.
  const openWeek =
    freeRunning && lifts === 0 && runs === 0 && workouts.length === 0;
  // Only announce days that actually changed. A regenerated plan can
  // move several days, even when the chosen count changes by one.
  const signature = Array.from(
    { length: 7 },
    (_, day) => schedule.find((d) => d.day === day)?.type ?? "rest"
  ).join(",");
  const [prior, setPrior] = useState({ last: signature, change: "" });
  if (signature !== prior.last) {
    const previous = prior.last.split(",");
    const describe = (value: string) =>
      value === "both" ? "lift and run" : value;
    const change = signature
      .split(",")
      .flatMap((type, day) =>
        previous[day] === type
          ? []
          : [
              `${DAY_LABELS[day]} changed from ${describe(previous[day])} to ${describe(type)}.`,
            ]
      )
      .join(" ");
    setPrior({ last: signature, change });
  }
  const active = schedule.filter((day) => day.type !== "rest").length;
  const rests = schedule.length - active;
  const liveWeek = compact || !!onEdit;
  const workoutIndex = detail
    ? liftIndexForDayOfWeek(schedule, detail.day)
    : -1;
  const workout = detail ? workouts[workoutIndex] : undefined;
  const run =
    detail &&
    runDays.find(
      (day) => day.date && parseLocalDate(day.date).getDay() === detail.day
    );
  const runTemplate =
    run &&
    RUN_TEMPLATES.find(
      (template) => template.id === (run.userOverride || run.templateId)
    );
  // The name says a long run's distance ("Long 6K", "Long 3.7 mi"); its
  // minutes are the runner's own, when a confirmed pace gives them.
  const runName = runTemplate && runTemplateName(runTemplate.name, unit);
  const runMinutes = runTemplate
    ? runMinutesLine(runTemplate, easyPaceSPerKm, intervalPaceSPerKm)
    : null;
  /* The lifts the week holds, in the order they come (FV3): what the days
     and minutes just chosen built, named as Train will name them. */
  const liftNames =
    draft && !openWeek && lifts > 0 && workouts.length > 0
      ? liftWeekDayNames(workouts.map((w) => w.dayName)).join(", ")
      : null;
  return (
    <section
      className={cn(
        "rounded-2xl bg-card surface-flat p-4",
        compact ? "space-y-2" : "space-y-3"
      )}
      aria-label={draft ? "Draft week" : "Your week"}
    >
      {liveWeek ? (
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h2 className="text-base font-semibold">
            {draft ? (
              "Draft week"
            ) : openWeek ? (
              "Just log runs"
            ) : (
              <InlineNumerals>{`${lifts + runs} ${lifts + runs === 1 ? "session" : "sessions"}`}</InlineNumerals>
            )}
          </h2>
          {onEdit ? (
            <Button
              variant="secondary"
              size="md"
              aria-label="Edit week"
              onClick={onEdit}
            >
              <Pencil className="size-4" aria-hidden="true" />
              Edit
            </Button>
          ) : (
            !freeRunning && (
              <span className="text-sm text-muted-foreground">
                <InlineNumerals>{`${rests} rest ${rests === 1 ? "day" : "days"}`}</InlineNumerals>
              </span>
            )
          )}
        </div>
      ) : (
        <div>
          <h2 className="text-base font-semibold">
            {draft ? "Draft week" : "Your week"}
          </h2>
          {/* The reveal's own heading has just said the counts. */}
          {(draft || openWeek) && (
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {openWeek ? (
                "Just log runs"
              ) : (
                <>
                  {/* A week of runs alone says its runs, not "0 lifts" (the
                  plan reveal shows this card to a runner, DS12). */}
                  {(lifts > 0 || runs === 0) && (
                    <>
                      <span className="font-mono tabular-nums">{lifts}</span>{" "}
                      {lifts === 1 ? "lift" : "lifts"}
                    </>
                  )}
                  {runs > 0 && (
                    <>
                      {lifts > 0 && " · "}
                      <span className="font-mono tabular-nums">
                        {runs}
                      </span>{" "}
                      {runs === 1 ? "run" : "runs"}
                    </>
                  )}
                  {freeRunning && " · run when you like"}
                </>
              )}
            </p>
          )}
          {liftNames && (
            <p className="text-sm text-muted-foreground">{liftNames}</p>
          )}
        </div>
      )}
      {/* The seven days share the card's width at every width and text
          size, as Home's week strip does: they give way rather than scroll
          a day out of sight. A day too narrow for its three letters shows
          the first, and its place in the week tells the S's and T's apart.
          The icons are px, so larger text does not widen them. */}
      <div
        className={cn(
          "grid grid-cols-7",
          liveWeek
            ? "gap-[3px] -mx-2"
            : draft
              ? "gap-[4px] -mx-3 py-1"
              : "gap-[2px] -mx-2"
        )}
      >
        {orderedDays.map(({ day, type }, index) => (
          <Button
            key={day}
            variant="ghost"
            aria-pressed={selected === day}
            aria-label={`${DAY_LABELS[day]}: ${freeRunning && type === "rest" ? "open day" : type === "both" ? "lift and run" : type}`}
            onClick={() =>
              setSelected((prev) =>
                prev === day &&
                (compact || (workouts.length === 0 && runDays.length === 0))
                  ? null
                  : day
              )
            }
            className={cn(
              "@container w-full min-w-0 px-0 flex-col text-micro",
              liveWeek
                ? cn(
                    "gap-1 rounded-xl py-1 font-medium",
                    selected === day && "ring-2 ring-foreground"
                  )
                : draft
                  ? cn(
                      "min-h-[84px] gap-2 rounded-full font-semibold",
                      CAPSULE[type],
                      selected === day &&
                        "ring-2 ring-primary ring-offset-2 ring-offset-card"
                    )
                  : cn(
                      "min-h-[64px] gap-1.5 px-[4px] py-2",
                      selected === day && "bg-muted ring-1 ring-primary"
                    )
            )}
          >
            <span className="@max-[2.75em]:hidden">{DAY_LABELS[day]}</span>
            <span className="hidden @max-[2.75em]:inline">
              {DAY_LABELS[day].charAt(0)}
            </span>
            {liveWeek ? (
              <span
                key={type}
                className="flex w-full flex-col gap-1 items-center transition-[opacity,transform] duration-200 ease-out starting:opacity-0 starting:scale-95"
                aria-hidden="true"
              >
                <span
                  className={cn(
                    "flex min-h-10 w-full flex-wrap items-center justify-center rounded-xl",
                    type === "rest"
                      ? "bg-muted text-muted-foreground"
                      : type === "both"
                        ? "bg-muted"
                        : type === "lift"
                          ? "bg-lifting/10"
                          : "bg-running/10"
                  )}
                >
                  {(type === "lift" || type === "both") && (
                    <LiftIcon
                      className={cn(
                        SPORT_INK.lift,
                        type === "both" ? "size-[14px]" : "size-[19px]"
                      )}
                    />
                  )}
                  {(type === "run" || type === "both") && (
                    <RunIcon
                      className={cn(
                        SPORT_INK.run,
                        type === "both" ? "size-[14px]" : "size-[19px]"
                      )}
                    />
                  )}
                  {type === "rest" && "–"}
                </span>
                <span className="capitalize @max-[2.4em]:hidden">
                  {type === "rest" && freeRunning ? "Open" : type}
                </span>
              </span>
            ) : draft ? (
              <span
                className={cn(
                  "flex min-h-[20px] flex-col items-center justify-center",
                  // Each half's own mark, on its own half.
                  type === "both" ? "gap-[6px]" : "gap-[2px]"
                )}
                aria-hidden="true"
              >
                {(type === "lift" || type === "both") && (
                  <LiftIcon className="size-[18px]" />
                )}
                {(type === "run" || type === "both") && (
                  <RunIcon className="size-[18px]" />
                )}
                {type === "rest" && (
                  <span className="h-[2px] w-[12px] rounded-full bg-current" />
                )}
              </span>
            ) : (
              <DayBars type={type} index={index} />
            )}
          </Button>
        ))}
      </div>
      {liveWeek && !openWeek && (
        <div
          className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm font-semibold"
          aria-live="polite"
          aria-atomic="true"
        >
          <span className="sr-only">{prior.change}</span>
          {lifts > 0 && (
            <span className="inline-flex items-center gap-1">
              <LiftIcon
                className={cn("size-4", SPORT_INK.lift)}
                aria-hidden="true"
              />
              <InlineNumerals>{`${lifts} ${lifts === 1 ? "lift" : "lifts"}`}</InlineNumerals>
            </span>
          )}
          {runs > 0 && (
            <span className="inline-flex items-center gap-1">
              <RunIcon
                className={cn("size-4", SPORT_INK.run)}
                aria-hidden="true"
              />
              <InlineNumerals>{`${runs} ${runs === 1 ? "run" : "runs"}`}</InlineNumerals>
            </span>
          )}
          <span className="ml-auto font-normal text-muted-foreground">
            <InlineNumerals>{`${active} active ${active === 1 ? "day" : "days"}`}</InlineNumerals>
          </span>
        </div>
      )}
      {compact && liftNames && (
        <p className="text-sm text-muted-foreground">{liftNames}</p>
      )}
      {(!compact || detail) && (
        <div className="space-y-3" aria-live="polite">
          <p className="text-sm text-muted-foreground">
            {detail
              ? `${DAY_LABELS[detail.day]} · ${freeRunning && detail.type === "rest" ? "Run when it suits you." : detail.type === "both" ? "Lift and run" : detail.type === "lift" ? "Lift" : detail.type === "run" ? "Run" : "Rest day"}`
              : "Tap a day to see what is in it."}
          </p>
          {workout && (
            <div className="space-y-2">
              <h3 className={cn("text-base font-semibold", SPORT_INK.lift)}>
                {liftDayNameIn(
                  workouts.map((w) => w.dayName),
                  workoutIndex,
                  workout.dayName
                )}
              </h3>
              {/* Each lift's picture gives way under 16em (double text on a
                narrow phone), leaving the name and its sets the row. */}
              <ul className="@container">
                {workout.exercises.map((exercise, index) => (
                  <li
                    key={exercise.instanceId ?? `${exercise.name}-${index}`}
                    className="row-divider flex items-center gap-3 py-2 text-sm [--row-end:0px] [--row-start:52px] @max-[16em]:[--row-start:0px]"
                  >
                    <ExerciseThumb
                      exerciseId={exercise.exerciseId}
                      size="sm"
                      className="@max-[16em]:hidden"
                    />
                    <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span className="min-w-0 max-w-full">
                        {exercise.name}
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        <InlineNumerals>{`${exercise.sets} × ${formatRepTarget(exercise)}${exercise.repUnit === "seconds" ? "" : " reps"}`}</InlineNumerals>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {runTemplate && runName && (
            <div className="space-y-1">
              <h3 className={cn("text-base font-semibold", SPORT_INK.run)}>
                <InlineNumerals>
                  {runMinutes ? `${runName} · ${runMinutes}` : runName}
                </InlineNumerals>
              </h3>
              <p className="text-sm text-muted-foreground">
                {runTemplate.description}
              </p>
            </div>
          )}
        </div>
      )}
      {freeRunning && (
        <p className="text-sm text-muted-foreground">
          Run when it suits you. Tropos won’t schedule your runs.
        </p>
      )}
    </section>
  );
}
