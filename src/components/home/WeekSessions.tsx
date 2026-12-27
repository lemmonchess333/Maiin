import { SkeletonText } from "@/components/LoadingSkeleton";
import InlineNumerals from "@/components/ui/InlineNumerals";
import type { WeekExtras } from "@/lib/homeHero";

/**
 * The head of Home's week card: "This week", the sessions done of the
 * plan's beside it ("4 of 6 sessions"), and the next session under it ("Long
 * run tomorrow"). The owner's pick of 26 December 2026 (DESIGN_DECISIONS
 * §14bd): the count led as a large figure, over the same week the segments
 * draw. A week that plans nothing (a free runner's) says how many were done.
 * `weekSessions` and `nextSessionLine` (homeHero.ts) decide the words.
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
  /** Under a row about the person (`HomeMomentRow`), which leads the card:
   *  a small heading and the count, with nothing under them. */
  brief?: boolean;
}) {
  const noun = (of ?? done) === 1 ? "session" : "sessions";
  const extras = [
    { count: extra?.lifts ?? 0, one: "lift", many: "lifts" },
    { count: extra?.runs ?? 0, one: "run", many: "runs" },
  ].filter((e) => e.count > 0);
  return (
    <div
      ref={brief ? undefined : measure}
      style={
        !brief && !counted && heldHeight ? { minHeight: heldHeight } : undefined
      }
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <h2 className={brief ? "text-sm font-semibold" : "text-h3 font-bold"}>
          This week
        </h2>
        <p data-week-count="" className="text-sm text-muted-foreground">
          <span className="font-mono tabular-nums">
            {counted ? (
              done
            ) : (
              <SkeletonText data-week-pending="">0</SkeletonText>
            )}
          </span>
          {of !== null && (
            <>
              {" of "}
              <span className="font-mono tabular-nums">{of}</span>
            </>
          )}{" "}
          {noun}
          {of !== null &&
            counted &&
            !brief &&
            extras.map(({ count, one, many }) => (
              <span key={one} className="whitespace-nowrap">
                {" · "}
                <span className="font-mono tabular-nums">+{count}</span>{" "}
                {count === 1 ? one : many}
              </span>
            ))}
        </p>
      </div>
      {next && !brief && (
        <p className="mt-0.5 text-sm text-muted-foreground">
          <InlineNumerals>{next}</InlineNumerals>
        </p>
      )}
    </div>
  );
}
