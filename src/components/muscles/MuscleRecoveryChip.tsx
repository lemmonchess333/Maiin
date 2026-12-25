import { THEME } from "@/lib/theme";
import type { RecoveryStatus } from "@/lib/muscleRecovery";

/** Still-loaded muscles stay in the lifting register (the map's own
 *  palette); ready takes the success token. The three dots the heat map's
 *  legend carried, unchanged (Hist7 call 4: they stay as they are). */
function recoveryDotColor(status: RecoveryStatus): string {
  if (status === "ready") return THEME.success;
  if (status === "nearly") return THEME.liftingLight;
  return THEME.lifting;
}

/**
 * A muscle's recovery as of today, beside its row: "ready", or "~1d" until
 * it is. A NOW-state, read over the last week whatever the page's range;
 * the map's legend carried it on each group until Hist7 made the rows the
 * legend. Spoken as a sentence: `title` is a hover affordance on a phone
 * surface, so without the label a reader is announced "tilde one d".
 */
export default function MuscleRecoveryChip({
  name,
  status,
  readyInDays,
}: {
  /** The muscle as the row names it: "Quads". */
  name: string;
  status: RecoveryStatus;
  readyInDays: number;
}) {
  const sentence =
    status === "ready"
      ? `${name} is recovered`
      : `${name} ready in ~${readyInDays}d`;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted/60 px-1.5 py-0.5 text-xs font-semibold text-muted-foreground"
      title={sentence}
      aria-label={sentence}
      role="img"
    >
      <span
        className="size-1.5 rounded-full"
        style={{ background: recoveryDotColor(status) }}
        aria-hidden="true"
      />
      {status === "ready" ? (
        "ready"
      ) : (
        /* ONE element, not three: `gap-1` spaces every flex child, so a
           bare `~` and `d` either side of the number would stand apart
           from the figure they qualify ("~ 1 d"). */
        <span className="font-mono tabular-nums">~{readyInDays}d</span>
      )}
    </span>
  );
}
