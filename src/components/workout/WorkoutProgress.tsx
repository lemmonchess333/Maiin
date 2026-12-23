import type { ReactNode } from "react";
import { useElapsedSeconds } from "@/hooks/useElapsedSeconds";
import type { LiftFigure } from "@/lib/liftFigures";
import { formatClock } from "@/utils/formatters";
import { cn } from "@/lib/utils";
import RollingNumber from "@/components/ui/RollingNumber";

/**
 * The session so far, on one line under its name: the time, the sets that
 * count done of planned, and the work, kg/lb lifted (or reps for a
 * bodyweight session). It was three figures a size up with a word under
 * each, a band of its own between the name and the exercises.
 *
 * Only this component updates each second, leaving the set editor
 * untouched. Completed sets and volume roll through `RollingNumber`.
 */
export default function WorkoutProgress({
  startedAt,
  completed,
  total,
  work,
}: {
  startedAt: number;
  completed: number;
  total: number;
  work: LiftFigure;
}) {
  const elapsed = useElapsedSeconds(startedAt);
  return (
    /* One line under the session's name. At the largest text on a small
       phone the work lifted gives its line to the sets, and waits for the
       finish. */
    <dl className="@container flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-sm">
      <Figure label="time" quiet>
        {formatClock(elapsed)}
      </Figure>
      <Figure label="sets">
        <span aria-hidden="true">
          <RollingNumber value={completed} />/{total}
        </span>
        <span className="sr-only">
          {completed} of {total}
        </span>
      </Figure>
      <Figure label={work.unit} className="@max-[12em]:hidden">
        <RollingNumber value={work.to} formatted={work.format(work.to)} />
      </Figure>
    </dl>
  );
}

/** A figure and its word on one line; the clock says what it is itself. */
function Figure({
  label,
  quiet = false,
  className,
  children,
}: {
  label: string;
  quiet?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-row-reverse items-baseline justify-end gap-1",
        className
      )}
    >
      <dt
        className={
          quiet ? "sr-only" : "whitespace-nowrap text-muted-foreground"
        }
      >
        {label}
      </dt>
      <dd className="whitespace-nowrap font-semibold font-mono tabular-nums text-foreground">
        {children}
      </dd>
    </div>
  );
}
