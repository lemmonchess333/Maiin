import InlineNumerals from "@/components/ui/InlineNumerals";
import SectionLabel from "@/components/ui/SectionLabel";
import { formatLoad, type LiftUnit } from "@/lib/liftLoad";

/**
 * The lifting on setup's plan reveal (DS12 call 3): the weights the plan
 * starts its main lifts on, how a lift climbs in the rules sheet's own
 * words (`climbSummary`), the race build's leg trim with its count, and
 * the plan's lighter weeks (`lighterWeeksLine`). No projected weights: the
 * plan raises a weight when its sets are made, so no week can be dated.
 */
export default function RevealLifting({
  lifts,
  unit,
  climb,
  legTrim,
  lighterWeeks,
}: {
  lifts: readonly { name: string; kg: number }[];
  unit: LiftUnit;
  climb: string;
  legTrim: string | null;
  /** The plan's lighter weeks; null for a plan that has none. */
  lighterWeeks: string | null;
}) {
  return (
    <section
      className="rounded-2xl bg-card surface-flat p-4 space-y-3"
      aria-label="Your lifting"
    >
      <SectionLabel className="text-lifting-strong">Your lifting</SectionLabel>
      {lifts.length > 0 && (
        <ul
          aria-label="Where your main lifts start"
          className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6rem),1fr))] gap-3"
        >
          {lifts.map((lift) => (
            <li key={lift.name} className="flex min-w-0 flex-col gap-0.5">
              {/* The weight first, so three of them stand on one line
                  whatever the names wrap to. */}
              <span className="text-xl font-figure font-bold">
                {formatLoad(lift.kg, unit)}
              </span>
              <span className="text-xs text-muted-foreground break-words">
                {lift.name}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm">{climb}</p>
      {legTrim && (
        <p className="text-sm">
          <InlineNumerals>{legTrim}</InlineNumerals>
        </p>
      )}
      {lighterWeeks && (
        <p className="text-sm text-muted-foreground">{lighterWeeks}</p>
      )}
    </section>
  );
}
