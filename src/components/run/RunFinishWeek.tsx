import FinishWeek from "@/components/workout/FinishWeek";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { useSessionWeek } from "@/hooks/useSessionWeek";

/**
 * The week on a saved run's finish, as a lift's has it: Home's segments for
 * the week the run was done in, with what comes next as their caption. The
 * run's finish drew the same week as a white card of its own, further down,
 * and said the next run in a loose grey line under that.
 *
 * Its own file because the run's finish loads it once the run is saved, with
 * the read it needs, and not with the page.
 */
export default function RunFinishWeek({
  sessionDay,
  next,
}: {
  /** The day the run counts for, "yyyy-MM-dd". */
  sessionDay: string;
  /** What comes next ("Next: Tempo run · Saturday"), or null. */
  next: string | null;
}) {
  const read = useSessionWeek(sessionDay);
  if (read.status !== "failed")
    return (
      <FinishWeek read={read} sessionDay={sessionDay} next={next} sport="run" />
    );
  // The week could not be read: what comes next is still known.
  return next ? (
    <p className="text-center text-sm text-muted-foreground">
      <InlineNumerals>{next}</InlineNumerals>
    </p>
  ) : null;
}
