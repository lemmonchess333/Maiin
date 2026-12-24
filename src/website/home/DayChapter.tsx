import type { ReactNode } from "react";
import type { CoverWordName } from "@/website/art/coverWords";
import CoverWord, { type CoverTone } from "@/website/parts/CoverWord";
import type { DayKey } from "@/website/data/types";

/**
 * One day of Home's week. The header's strip finds a day by `data-day` and
 * links to its id (`chrome/useWeekPlace.ts`); a dark one says so in its
 * class.
 */
export default function DayChapter({
  day,
  word,
  className = "",
  children,
}: {
  day: DayKey;
  word: Extract<CoverWordName, `${string}day`>;
  className?: string;
  children: ReactNode;
}) {
  const id = word.toLowerCase();
  return (
    <section
      id={id}
      data-day={day}
      aria-labelledby={`${id}-title`}
      className={`site-section ${className}`}
    >
      {children}
    </section>
  );
}

/** The day's name across the column, and what is on that day under it. */
export function DayName({
  word,
  tone,
  children,
  className,
}: {
  word: Extract<CoverWordName, `${string}day`>;
  tone: CoverTone;
  /** "Full Body A · 49 min, 12 sets" */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <CoverWord id={`${word.toLowerCase()}-title`} word={word} tone={tone} />
      {children && <p className="day-facts">{children}</p>}
    </div>
  );
}
