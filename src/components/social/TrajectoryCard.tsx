import SectionLabel from "@/components/ui/SectionLabel";
import { Zap, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { type PersonalTrajectory } from "@/lib/personalTrajectory";
import { THEME } from "@/lib/theme";
import Tooltip from "@/components/ui/Tooltip";
import { Spinner } from "@/components/ui/Spinner";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { storedKmLabel } from "@/lib/runLabels";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { withSign } from "@/utils/formatters";

/**
 * The week card on the Following feed: this week's sessions against last
 * week's, the one measure a lifter and a runner share (Polish2 call 5).
 * It began as the stand-in for the friends board, for someone following
 * too few people for a board to mean anything. The board went on 11
 * November 2026 (Trim1 call 3(a)), and this is the slot's one card, for
 * anyone who follows someone.
 *
 * SOC-P1c: presentational — FeedView owns the getPersonalTrajectory
 * fetch (same one-shot read, just lifted), so an empty week renders no
 * card at all rather than a grid of zeros. It sits under the third
 * post, not above the feed.
 *
 * The outer shape is a p-4 rounded-2xl card with a header row: Zap, the
 * title and a "This week" pill.
 */
export default function TrajectoryCard({
  data,
  loading,
}: {
  data: PersonalTrajectory | null;
  loading: boolean;
}) {
  const thisWeek = data?.thisWeek;
  const lastWeek = data?.lastWeek;
  const delta = data?.delta ?? 0;
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  const sessionsUnit = (n: number) => (n === 1 ? "session" : "sessions");

  // The delta is neutral: its arrow and sign say which way (DS10: coral
  // means running, green is a tick). Level is the muted grey.
  const deltaColor =
    delta === 0 ? "hsl(var(--muted-foreground))" : THEME.chrome.text;

  const deltaBg =
    delta === 0 ? "hsl(var(--muted-foreground) / 0.08)" : THEME.chrome.tint;

  const DeltaIcon = delta > 0 ? TrendingUp : delta < 0 ? TrendingDown : Minus;

  return (
    <div className="p-4 rounded-2xl bg-card border border-border/60 dark:border-transparent surface-flat">
      <div className="flex items-center gap-2 mb-3">
        <Zap className="size-5" style={{ color: THEME.chrome.text }} />
        <div className="flex-1">
          <h3 className="text-base font-bold">Your trajectory</h3>
        </div>
        <span className="text-xs text-muted-foreground">This week</span>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-6">
          <Spinner size="sm" variant="muted" label="Loading trajectory" />
        </div>
      )}

      {!loading && thisWeek && lastWeek && (
        <>
          {/* Hero row — this week's sessions + delta chip.
              Suppress the delta chip entirely when this week has no
              sessions — showing "-2" before the user has logged anything
              for the new week reads as a failure-state in red. The
              "Start your week" zero-state nudge below is the calmer
              prompt to action. The row wraps, so at large text the chip
              goes under the count rather than past the card. */}
          <div className="flex flex-wrap items-baseline gap-2 mb-3">
            <span className="inline-flex items-baseline gap-1.5">
              <span
                className="text-3xl font-figure tabular-nums font-extrabold"
                style={{ color: THEME.chrome.text }}
              >
                {thisWeek.sessions}
              </span>
              <span className="text-sm text-muted-foreground font-medium">
                {sessionsUnit(thisWeek.sessions)}
              </span>
            </span>
            {thisWeek.sessions > 0 && (
              /* The delta compares against last week's running total at
                 the same elapsed point in the week (fair like-for-like)
                 rather than its full-week total. Tap surfaces a Tooltip
                 spelling out the comparison so curious users can
                 resolve why the delta doesn't match the visible
                 "Last week N sessions" baseline row below it (which is
                 intentionally the full prior week, kept as an
                 aspirational target). The chip is a real <button type="button"> so
                 the Tooltip can wire aria-describedby and keyboard
                 focus correctly — Tooltip provides the accessible
                 name so the prior aria-label has been dropped. */
              <Tooltip
                content="Compared with last week at this same point in the week. The whole of last week is shown below."
                placement="bottom"
              >
                <button
                  type="button"
                  className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold"
                  style={{
                    /* Pair, not `${deltaColor}14` — the null/zero branches
                       are var() strings and hex-alpha concat onto them is
                       invalid CSS. */
                    backgroundColor: deltaBg,
                    color: deltaColor,
                  }}
                >
                  <DeltaIcon size={12} />
                  {delta === 0
                    ? "Same"
                    : withSign(delta, String(Math.abs(delta)))}
                </button>
              </Tooltip>
            )}
          </div>

          {/* Last week baseline — kept even at zero so the user has
              a target to beat. */}
          <div className="flex items-center justify-between text-xs text-muted-foreground mb-3">
            <span>Last week</span>
            <span className="font-mono tabular-nums">
              {lastWeek.sessions} {sessionsUnit(lastWeek.sessions)}
            </span>
          </div>

          {/* Breakdown — km + kg split */}
          <div className="flex items-center gap-4 pt-3 border-t border-border/30">
            <div className="flex-1">
              <SectionLabel>Running</SectionLabel>
              {/* Stored in km, shown in the reader's unit, as the lift
                  column beside it is. */}
              <p className="text-sm font-mono tabular-nums font-bold mt-0.5">
                {storedKmLabel(thisWeek.km, distanceUnit, false, 1)}{" "}
                <span className="text-xs text-muted-foreground font-normal">
                  {distanceUnitLabel(distanceUnit)}
                </span>
              </p>
            </div>
            <div className="flex-1">
              <SectionLabel>Lifting</SectionLabel>
              <p className="text-sm font-mono tabular-nums font-bold mt-0.5">
                {Math.round(
                  liftVolumeIn(thisWeek.kg, liftUnit)
                ).toLocaleString()}{" "}
                <span className="text-xs text-muted-foreground font-normal">
                  {liftUnitLabel(liftUnit)}
                </span>
              </p>
            </div>
          </div>

          {/* Zero-state nudge — no lift, no run this week yet */}
          {thisWeek.sessions === 0 && (
            <p className="text-xs text-muted-foreground text-center mt-3">
              {lastWeek.sessions > 0
                ? "Start your week. Beat last week"
                : "Start your week with your first workout or run"}
            </p>
          )}
        </>
      )}
    </div>
  );
}
