import type { CircleBarCell } from "@/features/goalSpace/circleWeek";
import { cn } from "@/lib/utils";

/** The most sessions drawn a cell each. Past it the cells are thinner than
 *  the gaps between them, so each kind is one length instead. */
const CELLS_MAX = 36;

const FILL: Record<CircleBarCell, string> = {
  run: "bg-running",
  lift: "bg-lifting",
  planned: "bg-track",
};

/**
 * A Circle's week as one bar: a cell for each session everyone had planned,
 * filled with its sport's colour in the order the days came. `thin` is the
 * row's on Together. The words beside it say the same figure, so it is
 * decoration to a screen reader.
 */
export default function CircleWeekBar({
  bar,
  thin = false,
}: {
  bar: readonly CircleBarCell[];
  thin?: boolean;
}) {
  const height = thin ? "h-[5px]" : "h-[8px]";
  const lengths =
    bar.length > CELLS_MAX
      ? (["run", "lift", "planned"] as const).map((kind) => ({
          kind,
          length: bar.filter((cell) => cell === kind).length,
        }))
      : bar.map((kind) => ({ kind, length: 1 }));
  return (
    <div className="flex w-full gap-[3px]" aria-hidden data-testid="circle-bar">
      {lengths.map(({ kind, length }, i) =>
        length > 0 ? (
          <span
            key={i}
            data-cell={kind}
            className={cn("min-w-0 basis-0 rounded-full", height, FILL[kind])}
            style={{ flexGrow: length }}
          />
        ) : null
      )}
    </div>
  );
}
