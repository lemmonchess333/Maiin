import { SkeletonText } from "@/components/LoadingSkeleton";
import InlineNumerals from "@/components/ui/InlineNumerals";
import type { WeekExtras } from "@/lib/homeHero";

/**
 * The line above Home's week segments (DS4): the week's sessions done,
 * out of the plan's, and the next session ("4 of 6 sessions this week",
 * "Long run tomorrow"). The count is a figure on its own and the words
 * are its caption; a week that plans nothing (a free runner's) says how
 * many were done. `weekSessions` and `nextSessionLine` (homeHero.ts)
 * decide both.
 *
 * A session beyond the plan is named by its sport ("+1 run"). It said "+1
 * extra", which left the line under the segments to say what the extra was
 * by counting the whole week a second time.
 */
export default function WeekSessions({
  done,
  of,
  extra,
  counted = true,
  next,
  measure,
  heldHeight,
  brief = false,
}: {
  done: number;
  /** The sessions the week plans, or null when it plans none. */
  of: number | null;
  /** Sessions done beyond the plan, by sport. */
  extra?: WeekExtras;
  /** False while the week's sessions are read: a zero then is a guess, so
   *  the count's place is held rather than say none were done (§10a). */
  counted?: boolean;
  /** The next session, or null. */
  next: string | null;
  /** Remembers how tall the line was (`useRememberedHeight`)... */
  measure?: (element: HTMLElement | null) => void;
  /** ...so that until the sessions are counted it is as tall as last time:
   *  "+1 run" often puts the next session on a line of its own, and the
   *  days and the cards under it moved down as it arrived. */
  heldHeight?: number | null;
  /** The line under a row about the person (`HomeMomentRow`), which holds
   *  the card's one loud figure: a small heading and the count beside it. */
  brief?: boolean;
}) {
  const noun = (of ?? done) === 1 ? "session" : "sessions";
  const extras = [
    { count: extra?.lifts ?? 0, one: "lift", many: "lifts" },
    { count: extra?.runs ?? 0, one: "run", many: "runs" },
  ].filter((e) => e.count > 0);
  if (brief)
    return (
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 pt-1 text-sm">
        <span className="font-semibold text-foreground">This week</span>
        <span className="text-muted-foreground">
          <span className="font-mono tabular-nums">
            {counted ? (
              done
            ) : (
              <SkeletonText data-week-pending="">0</SkeletonText>
            )}
          </span>
          {of !== null && (
            <>
              {" "}
              of <span className="font-mono tabular-nums">{of}</span>
            </>
          )}{" "}
          {noun}
        </span>
      </p>
    );
  return (
    <div
      ref={measure}
      className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"
      style={!counted && heldHeight ? { minHeight: heldHeight } : undefined}
    >
      <p className="text-sm text-muted-foreground">
        <span className="text-h2 font-extrabold leading-none font-figure text-foreground">
          {counted ? done : <SkeletonText data-week-pending="">0</SkeletonText>}
        </span>{" "}
        {of !== null ? (
          <>
            of <span className="font-mono tabular-nums">{of}</span> {noun} this
            week
            {counted &&
              extras.map(({ count, one, many }) => (
                <span key={one} className="whitespace-nowrap">
                  {" · "}
                  <span className="font-mono tabular-nums">+{count}</span>{" "}
                  {count === 1 ? one : many}
                </span>
              ))}
          </>
        ) : (
          `${noun} this week`
        )}
      </p>
      {next && (
        <p className="text-sm text-muted-foreground">
          <InlineNumerals>{next}</InlineNumerals>
        </p>
      )}
    </div>
  );
}
