import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StatJob = "lifting" | "running" | "nutrition" | "achievement";

/* The text step of each job's colour: AA on the page in both themes. */
const JOB_TEXT: Record<StatJob, string> = {
  lifting: "text-lifting-strong",
  running: "text-running-strong",
  nutrition: "text-nutrition-strong",
  achievement: "text-achievement-strong",
};

/** One of the recap's numbers, big, over the words that say what it is
 *  (DS3's recap card). A figure that belongs to one job takes that job's
 *  colour; one that counts across jobs (sessions, weight) stays the
 *  foreground, so the colour says something. The colour was a rule down
 *  the row's left edge, which gave the rows a second margin and put the
 *  colour beside the number, not on it (DESIGN_GUIDE §14v, 6 December 2026). The
 *  weekly review's cards and the year recap draw their figures with it.
 *  Under a picture (the weekly recap's week), the figures step down to
 *  `compact`, so the picture leads and the slide's button stays on the
 *  screen. */
export default function StatRow({
  job,
  value,
  caption,
  numeral = true,
  compact = false,
  children,
}: {
  /** The job the figure belongs to; none for a count across jobs. */
  job?: StatJob;
  /** The figure, or its count-up (`AnimatedNumber`). */
  value: ReactNode;
  caption: string;
  /** False for a word ("Steady"), which does not take the numeral face. */
  numeral?: boolean;
  /** A page title's size, under a picture that leads the slide. */
  compact?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p
        data-stat-job={job}
        className={cn(
          compact ? "text-h1" : "text-display",
          "font-extrabold leading-none",
          job ? JOB_TEXT[job] : "text-foreground",
          numeral && "font-figure tabular-nums"
        )}
      >
        {value}
      </p>
      <p className="mt-1.5 text-sm text-muted-foreground">{caption}</p>
      {children}
    </div>
  );
}
