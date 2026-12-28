import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import type { WeekDayState, WeekStripDay } from "@/lib/weekStripDays";

/* A day that holds nothing is a plain grey pill, in both themes and on
   both the card and the page (§14bd). In the dark theme it was a groove cut
   into the card, near black, and a week's rest days read as holes. */
const REST = "bg-muted-foreground/22";
const BEFORE = "bg-muted-foreground/10";

function stateClasses(state: WeekDayState): string {
  switch (state) {
    case "lift-done":
      return "bg-week-lift";
    case "run-done":
      return "bg-week-run";
    case "both-done":
      return "";
    case "planned":
      return "border-2";
    case "missed":
      return `border-2 border-dashed border-foreground/30 ${REST}`;
    case "rest":
      return REST;
    case "before":
      return BEFORE;
  }
}

/** A planned day's outline, in the colour of what it plans: at full
 *  strength today, the day's job, and a step quieter on the days after it,
 *  never under 3:1 on the card (at 1.6:1 it looked like a rest day switched
 *  off). It is hollow, down to the page, so a planned day and a rest day
 *  differ in shape as well as colour. */
const PLANNED_TODAY: Record<string, string> = {
  lift: "border-week-lift",
  run: "border-week-run",
};
const PLANNED_LATER: Record<string, string> = {
  lift: "border-week-lift/80 dark:border-week-lift/65",
  run: "border-week-run/80 dark:border-week-run/65",
};

/** A still-to-do session's look. */
function plannedClasses(sport: string, isToday: boolean): string {
  return cn("bg-background", (isToday ? PLANNED_TODAY : PLANNED_LATER)[sport]);
}

/** A day with a lift and a run done is split between the two. */
const BOTH_DONE: CSSProperties = {
  background:
    "linear-gradient(90deg, hsl(var(--week-lift)) 50%, hsl(var(--week-run)) 50%)",
};

const DONE = new Set<WeekDayState>(["lift-done", "run-done", "both-done"]);

/**
 * One day's segment of the week, as Home's week strip draws it
 * (`WeekStrip`) and the lift's finish screen draws the week the lift was
 * done in (`FinishWeek`): filled in its sport's colour when done, split
 * between the two for a day with both, outlined while planned, dashed for
 * a run whose day passed, plain grey otherwise. What each state means
 * is `weekStripDays`'s.
 *
 * Every segment is the same size, deliberately: a larger today breaks the
 * row on the one day a user looks at most. Today is its letter's disc,
 * selection a ring outside the segment, and the two compose.
 *
 * `arriving` is the session the screen is about, done just now: its
 * colour fills the track from the left once (`ds-segment-fill`), and
 * nothing glows (DS11 call 3: no glows). The motion runs only where motion
 * is welcome; under Reduce Motion the segment is drawn filled. A day that
 * is not done takes no arrival.
 */
export default function WeekSegment({
  day,
  selected = false,
  arriving = false,
}: {
  day: WeekStripDay;
  selected?: boolean;
  arriving?: boolean;
}) {
  const state = day.state;
  const style = state === "both-done" ? BOTH_DONE : undefined;
  const ring =
    selected && "ring-2 ring-foreground ring-offset-2 ring-offset-card";
  const lanes = day.day?.lanes;
  const runStillPlanned = lanes?.run === "planned" || lanes?.run === "active";
  const liftStillPlanned =
    lanes?.lift === "planned" || lanes?.lift === "active";
  const pendingSport: "lift" | "run" | null =
    state === "lift-done" && runStillPlanned
      ? "run"
      : state === "run-done" && liftStillPlanned
        ? "lift"
        : null;

  /* A double day where one sport is done and the other is still to do:
     the finished half fills in its sport's colour while the remaining half
     keeps the planned outline, so a hybrid athlete is never shown a solid
     completed bar while their second session is still ahead today. */
  if (pendingSport) {
    const liftEdge = plannedClasses("lift", day.isToday);
    const runEdge = plannedClasses("run", day.isToday);
    const fillInner = (cls: string) =>
      arriving ? (
        <div className={cn("ds-segment-fill h-full w-full", cls)} />
      ) : (
        <div className={cn("h-full w-full", cls)} />
      );
    return (
      <div
        data-state={state}
        data-pending-sport={pendingSport}
        data-today={day.isToday || undefined}
        data-arriving={arriving ? "" : undefined}
        className={cn("flex h-3.5 w-full overflow-hidden rounded-full", ring)}
      >
        {state === "lift-done" ? (
          <>
            <div className="h-full w-1/2 overflow-hidden">
              {fillInner("bg-week-lift")}
            </div>
            <div
              className={cn(
                "h-full w-1/2 rounded-r-full border-2 border-l-0",
                runEdge
              )}
            />
          </>
        ) : (
          <>
            <div
              className={cn(
                "h-full w-1/2 rounded-l-full border-2 border-r-0",
                liftEdge
              )}
            />
            <div className="h-full w-1/2 overflow-hidden">
              {fillInner("bg-week-run")}
            </div>
          </>
        )}
      </div>
    );
  }

  /* A double day with both lift and run still planned: left half outlined
     in the lift's colour, right half in the run's, matching `both-done`. */
  if (state === "planned" && day.sType === "both") {
    const liftEdge = plannedClasses("lift", day.isToday);
    const runEdge = plannedClasses("run", day.isToday);
    return (
      <div
        data-state={state}
        data-sport="both"
        data-today={day.isToday || undefined}
        className={cn(
          "flex h-3.5 w-full overflow-hidden rounded-full transition-colors",
          ring
        )}
      >
        <div
          className={cn(
            "h-full w-1/2 rounded-l-full border-2 border-r-0",
            liftEdge
          )}
        />
        <div
          className={cn(
            "h-full w-1/2 rounded-r-full border-2 border-l-0",
            runEdge
          )}
        />
      </div>
    );
  }

  if (arriving && DONE.has(state)) {
    return (
      <div
        data-state={state}
        data-today={day.isToday || undefined}
        data-arriving
        className={cn("h-3.5 w-full overflow-hidden rounded-full", REST, ring)}
      >
        <div
          className={cn("ds-segment-fill h-full w-full", stateClasses(state))}
          style={style}
        />
      </div>
    );
  }
  return (
    <div
      data-state={state}
      data-sport={state === "planned" ? day.sType : undefined}
      data-today={day.isToday || undefined}
      className={cn(
        "h-3.5 w-full rounded-full transition-colors",
        stateClasses(state),
        state === "planned" && plannedClasses(day.sType, day.isToday),
        ring
      )}
      style={style}
    />
  );
}
