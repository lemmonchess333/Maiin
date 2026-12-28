import type { ReactNode } from "react";
import { JOB_TEXT, type StatJob } from "@/components/review/statJob";
import { cn } from "@/lib/utils";

/** A list of `RecapLine`s: what a recap counts under its one figure. */
export function RecapLines({ children }: { children: ReactNode }) {
  return <ul>{children}</ul>;
}

/**
 * One of a recap's smaller numbers as a ruled row: what it is on the left,
 * the figure and its unit on the right. A figure that belongs to one job
 * takes that job's colour; one that counts across jobs stays the ink.
 */
export default function RecapLine({
  name,
  job,
  value,
  unit,
  numeral = true,
  children,
}: {
  name: string;
  job?: StatJob;
  value: ReactNode;
  unit?: string;
  /** False for a word ("Steady"), which does not take the numeral face. */
  numeral?: boolean;
  /** What stands under the name: a comparison, a way on. */
  children?: ReactNode;
}) {
  return (
    <li className="row-divider py-3 [--row-end:0px] [--row-start:0px]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <p className="text-base font-semibold text-foreground">{name}</p>
        <p className="text-sm text-muted-foreground">
          <span
            data-stat-job={job}
            className={cn(
              "text-h3 font-bold",
              job ? JOB_TEXT[job] : "text-foreground",
              numeral && "font-figure"
            )}
          >
            {value}
          </span>
          {unit && ` ${unit}`}
        </p>
      </div>
      {children}
    </li>
  );
}
