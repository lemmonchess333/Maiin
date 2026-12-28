import type { RecoveryStatus } from "@/lib/muscleRecovery";

/**
 * A muscle's recovery as of today, at the end of its row's second line:
 * "recovers in 1 day", and nothing once it has. It was a dot and "~1d" in
 * a pill beside the name, and nothing on the page said days until what. A
 * NOW-state, read over the last week whatever the page's range.
 */
export default function MuscleRecoveryNote({
  name,
  status,
  readyInDays,
}: {
  /** The muscle as the row names it: "Quads". */
  name: string;
  status: RecoveryStatus;
  readyInDays: number;
}) {
  if (status === "ready")
    return <span className="sr-only">{`${name} is recovered`}</span>;
  const days = `${readyInDays} ${readyInDays === 1 ? "day" : "days"}`;
  return (
    <span>
      <span className="sr-only">{`${name} recovers in ${days}`}</span>
      <span aria-hidden="true">{`recovers in ${days}`}</span>
    </span>
  );
}
