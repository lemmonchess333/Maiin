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
   The dark theme keeps the cut. */
const GROOVE = "bg-muted-foreground/15 dark:track-cut";
const STATE_CLASSES: Record<WeekDayState, string> = {
  "lift-done": "bg-lifting",
  "run-done": "bg-running",
  "both-done": "",
  planned: `border-2 ${GROOVE}`,
  missed: `border-2 border-dashed border-foreground/30 ${GROOVE}`,
  rest: GROOVE,
  before:
    "bg-muted-foreground/8 dark:bg-track/60 dark:shadow-[var(--ds-shadow-track)]",
};

/** A planned day's outline, in the colour of what it plans: at full
 *  strength today, when it is the day's job, and faint on the days still
 *  to come. A day with both takes the lift's: the outline says "still to
 *  do", and the label names both sessions. */
const PLANNED_EDGE: Record<string, string> = {
  lift: "border-lifting",
  run: "border-running",
  both: "border-lifting",
};
const PLANNED_EDGE_LATER: Record<string, string> = {
  lift: "border-lifting/45",
  run: "border-running/45",
  both: "border-lifting/45",
};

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
 * colour fills the track from the left once, with a soft glow of its
 * sport that settles (`ds-segment-fill`, `ds-segment-glow`). The glow is
 * a still, blurred layer whose opacity moves (§14h), and the motion runs
 * only where motion is welcome; under Reduce Motion the segment is drawn
 * filled, its glow settled. A day that is not done takes no arrival.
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
  if (arriving && DONE.has(state)) {
    return (
      <div className="relative w-full">
        <span
          aria-hidden="true"
          data-segment-glow
          className={cn(
            "ds-segment-glow pointer-events-none absolute inset-0 rounded-full",
            state === "run-done" ? "text-running" : "text-lifting"
          )}
        />
        <div
          data-state={state}
          data-today={day.isToday || undefined}
          data-arriving
          className={cn(
            "relative h-3.5 w-full overflow-hidden rounded-full",
            GROOVE,
            ring
          )}
        >
          <div
            className={cn(
              "ds-segment-fill h-full w-full",
              STATE_CLASSES[state]
            )}
            style={style}
          />
        </div>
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
        STATE_CLASSES[state],
        state === "planned" &&
          (day.isToday
            ? PLANNED_EDGE[day.sType]
            : PLANNED_EDGE_LATER[day.sType]),
        ring
      )}
      style={style}
    />
  );
}
