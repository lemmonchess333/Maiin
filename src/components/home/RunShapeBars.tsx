import { cn } from "@/lib/utils";

/** The most repeats drawn. */
const MOST_BARS = 12;
/** More repeats than this take a 1 px gap: at 2 px a bar was thinner than
 *  the gap beside it, and twelve repeats read as a barcode. */
const WIDE_GAP_BARS = 8;

/**
 * An interval run's shape at the end of its name's line: a tall bar for a
 * repeat, a short one for the rest after it. It draws what the line under
 * the name says, so it is not read out, and it is the first thing to go
 * when the name needs the width: the query is in rem, so larger text
 * counts as a narrower phone.
 */
export default function RunShapeBars({ repeats }: { repeats: number }) {
  const drawn = Math.min(repeats, MOST_BARS);
  const bars = drawn * 2 - 1;
  return (
    <span
      aria-hidden="true"
      data-run-shape={repeats}
      className={cn(
        "mb-[5px] flex h-[32px] w-[62px] min-w-0 items-end overflow-hidden @max-[20.3rem]:hidden",
        drawn > WIDE_GAP_BARS ? "gap-[1px]" : "gap-[2px]"
      )}
    >
      {Array.from({ length: bars }, (_, i) => (
        <span
          key={i}
          className={
            i % 2 === 0
              ? "h-full min-w-0 flex-1 rounded-[2px] bg-running-strong"
              : "h-[36%] min-w-0 flex-1 rounded-[2px] bg-running-strong/55"
          }
        />
      ))}
    </span>
  );
}
