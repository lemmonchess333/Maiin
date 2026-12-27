import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Two facts on a line with a dot between them ("Bench Press · 60 kg × 8").
 * Where they don't fit together the second takes a line of its own and the
 * dot goes: it hangs in the gap before the second fact, which on a
 * new line is outside the box and clipped. `MetaLine` is for a run of short
 * facts, each kept whole; here either may be long and wrap by itself.
 */
export default function DotPair({
  first,
  second,
  className,
}: {
  first: ReactNode;
  /** Left out, and there is no dot. */
  second?: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full flex-wrap items-center gap-x-[0.92em] [clip-path:inset(-0.5em_-0.5em_-0.5em_0)]",
        className
      )}
    >
      <span className="min-w-0">{first}</span>
      {second != null && second !== "" && (
        <>
          {" "}
          <span className="relative min-w-0">
            <span
              aria-hidden="true"
              className="absolute right-full w-[0.92em] text-center"
            >
              {"· "}
            </span>
            {second}
          </span>
        </>
      )}
    </span>
  );
}
