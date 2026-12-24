import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";
import type { WeekDayState, WeekStripDay } from "@/lib/weekStripDays";

/* A segment that holds nothing yet is a track (DESIGN_GUIDE §14o): in the
 * dark theme it is cut into the week card, so a done day's colour sits in
 * something. `track-cut` equals `bg-muted` in the light theme, so only
 * the states with no fill there name the theme. */
/* In the light theme the track is the page's own grey at 15%: `track-cut`
   there is the raised tile's near-white, 1.05:1 against the white card, so
   the seven segments all but vanished and an empty week read as no week.
   The dark theme keeps the cut. On the page (a lift's finish) there is no
   darker to cut to, so the dark track keeps the raised grey, as every
   track on the page does (§14o). */
const GROOVE = {
  card: "bg-muted-foreground/15 dark:track-cut",
  page: "bg-muted-foreground/15 dark:bg-muted",
};
const BEFORE = {
  card: "bg-muted-foreground/8 dark:bg-track/60 dark:shadow-[var(--ds-shadow-track)]",
  page: "bg-muted-foreground/8 dark:bg-muted/50",
};
type Surface = keyof typeof GROOVE;

function stateClasses(state: WeekDayState, surface: Surface): string {
  const groove = GROOVE[surface];
  switch (state) {
    case "lift-done":
      return "bg-lifting";
    case "run-done":
      return "bg-running";
    case "both-done":
      return "";
    case "planned":
      return "border-2";
    case "missed":
      return `border-2 border-dashed border-foreground/30 ${groove}`;
    case "rest":
      return groove;
    case "before":
      return BEFORE[surface];
  }
}

/** A planned day's outline, in the colour of what it plans, at full
 *  strength on every day still to do: the week is read ahead from here, and
 *  a faint ring over the groove's grey (1.6:1 on dark, 2:1 on light) looked
 *  like a rest day switched off. Nothing fills it, so a planned day and a
 *  rest day differ in shape as well as colour. A day with both takes the
 *  lift's: the outline says "still to do", and the label names both. */
const PLANNED_EDGE: Record<string, string> = {
  lift: "border-lifting",
  run: "border-running",
  both: "border-lifting",
};
/** Today's planned day holds a tint of its colour: the day's job. */
const PLANNED_TODAY: Record<string, string> = {
  lift: "bg-lifting/18 dark:bg-lifting/28",
  run: "bg-running/18 dark:bg-running/28",
  both: "bg-lifting/18 dark:bg-lifting/28",
};

/** A still-to-do session's look: its ring, and today its tint. */
function plannedClasses(sport: string, isToday: boolean): string {
  return cn(PLANNED_EDGE[sport], isToday && PLANNED_TODAY[sport]);
}

/** A day with a lift and a run done is split between the two. */
const BOTH_DONE: CSSProperties = {
  background:
    "linear-gradient(90deg, hsl(var(--lifting)) 50%, hsl(var(--running)) 50%)",
};

const DONE = new Set<WeekDayState>(["lift-done", "run-done", "both-done"]);

/**
 * One day's segment of the week, as Home's week strip draws it
 * (`WeekStrip`) and the lift's finish screen draws the week the lift was
 * done in (`FinishWeek`): filled in its sport's colour when done, split
 * between the two for a day with both, outlined while planned, dashed for
 * a run whose day passed, the bare track otherwise. What each state means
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
  surface = "card",
}: {
  day: WeekStripDay;
  selected?: boolean;
  arriving?: boolean;
  /** What the week stands on: Home's card, or the finish screen's page. */
  surface?: Surface;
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
              {fillInner("bg-lifting")}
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
              {fillInner("bg-running")}
            </div>
          </>
        )}
      </div>
    );
  }

  /* A double day with both lift and run still planned: left half outlined
     in lifting purple, right half in running coral, matching `both-done`. */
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
        className={cn(
          "h-3.5 w-full overflow-hidden rounded-full",
          GROOVE[surface],
          ring
        )}
      >
        <div
          className={cn(
            "ds-segment-fill h-full w-full",
            stateClasses(state, surface)
          )}
          style={style}
        />
      </div>
    );
  }
  const emptyRim =
    !selected &&
    surface === "card" &&
    (state === "rest" || state === "before") &&
    "dark:ring-1 dark:ring-inset dark:ring-border/80";
  return (
    <div
      data-state={state}
      data-sport={state === "planned" ? day.sType : undefined}
      data-today={day.isToday || undefined}
      className={cn(
        "h-3.5 w-full rounded-full transition-colors",
        stateClasses(state, surface),
        state === "planned" && plannedClasses(day.sType, day.isToday),
        emptyRim,
        ring
      )}
      style={style}
    />
  );
}
