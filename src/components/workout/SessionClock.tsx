import { useElapsedSeconds } from "@/hooks/useElapsedSeconds";
import { formatClock } from "@/utils/formatters";

/**
 * The session's running time under its name in the workout's top bar.
 * Only this ticks each second, leaving the set editor untouched.
 */
export default function SessionClock({ startedAt }: { startedAt: number }) {
  const elapsed = useElapsedSeconds(startedAt);
  return (
    <p className="font-mono text-base font-semibold leading-tight tabular-nums text-foreground">
      <span className="sr-only">Time </span>
      <span>{formatClock(elapsed)}</span>
    </p>
  );
}
