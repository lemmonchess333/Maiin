import type { CSSProperties } from "react";

/**
 * Every week of a finished plan, drawn filled (owner, 29 November 2026,
 * on the moments' mockups; Runna and Garmin close a plan this way): one
 * bar of the plan's weeks, each a segment in the running coral, with the
 * first and the last named under it ("Week 1", "Week 12"). A starter goal
 * counts stages, so its are "Stage 1" to "Stage 9", as Train names them.
 *
 * The segments fill in one after another as the reward opens
 * (`ds-plan-week-fill`, transform only), the whole bar inside about half a
 * second however many weeks it has. Under Reduce Motion they are filled.
 * The sentence above it ("You finished the last week of your plan.") says
 * what it shows, so the bar is hidden from a screen reader.
 */
export default function PlanWeeksBar({
  weeks,
  unit,
}: {
  /** The plan's length: its weeks, or a starter goal's stages. */
  weeks: number;
  unit: "week" | "stage";
}) {
  if (!Number.isInteger(weeks) || weeks < 1) return null;
  const name = unit === "stage" ? "Stage" : "Week";
  // The fill's stagger: 80 ms a segment, the whole bar inside 560 ms.
  const step = Math.min(80, 560 / weeks);
  return (
    <div aria-hidden="true" data-plan-weeks={weeks} className="w-full">
      <div
        className="grid gap-[5px]"
        style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: weeks }, (_, i) => (
          <span
            key={i}
            className="block h-2.5 overflow-hidden rounded-full bg-muted"
          >
            <span
              data-plan-week
              className="ds-plan-week-fill block h-full origin-left bg-running"
              style={
                {
                  animationDelay: `${Math.round(300 + i * step)}ms`,
                } as CSSProperties
              }
            />
          </span>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
        <span>{`${name} 1`}</span>
        {weeks > 1 && <span>{`${name} ${weeks}`}</span>}
      </div>
    </div>
  );
}
