import { SkeletonText } from "@/components/LoadingSkeleton";
import { cn } from "@/lib/utils";

/** A chart's reading, and whether it is the line that waits for data. */
export interface ChartReadingLine {
  text: string;
  /** A first-use line ("From 3 Dec, this compares…"), not a verdict. */
  waiting: boolean;
  /** The sentence is still being worked out: the range before is being
   *  read. `text` is then a sentence of the same kind, which is not
   *  shown. It holds the lines the real one will take at this card's
   *  width and the reader's text size, so the sentence landing moves
   *  nothing under it. */
  pending?: boolean;
}

/**
 * The reading line under a History chart's title (DS4, §14m words rules):
 * the verdict, one of the person's numbers and what it is compared with,
 * from `historyReadings`. In the card's own text colour, as the Sets per
 * muscle verdict already was: a reading never takes a good or bad colour
 * of its own, so the number, the colour and the words cannot disagree. A
 * line still waiting for data reads as the card's other first-use lines
 * do, muted. One whose sentence is on its way (`pending`) is a placeholder
 * of the sentence's own size.
 */
export default function ChartReading({
  line,
  className,
}: {
  line: ChartReadingLine | null;
  className?: string;
}) {
  if (!line) return null;
  if (line.pending) {
    return (
      <p
        className={cn("text-sm text-pretty font-semibold", className)}
        data-testid="chart-reading-pending"
      >
        <SkeletonText>{line.text}</SkeletonText>
      </p>
    );
  }
  return (
    <p
      className={cn(
        "text-sm text-pretty",
        line.waiting
          ? "text-muted-foreground"
          : "font-semibold text-foreground",
        className
      )}
      data-testid="chart-reading"
    >
      {line.text}
    </p>
  );
}
