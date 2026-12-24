import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { distanceLabel } from "@/lib/runLabels";
import { formatDayMonth, formatDuration } from "@/utils/formatters";
import { parseLocalDate } from "@/lib/dateHelpers";
import type { DistanceUnit } from "@/lib/distanceUnits";
import type { EaseWeekNudgeResult } from "@/lib/easeWeekNudge";
import { SHORT_TARGET_RATIO } from "@/lib/easeWeekNudge";
import { Collapse } from "@/components/ui/Collapse";
import OfferRow from "./OfferRow";

type ShortSessions = Extract<
  EaseWeekNudgeResult,
  { trigger: "short_sessions" }
>;
interface Props {
  trigger: "harder_ratings" | "pace_misses" | "short_sessions";
  count: number;
  total: number;
  evidence?: ShortSessions["evidence"];
  unit?: DistanceUnit;
  onEase: () => void;
  onDismiss: () => void;
}

/** Evidence-first suggestion. Only the existing preview's Apply changes a plan. */
export default function EaseWeekNudgeCard({
  trigger,
  count,
  total,
  evidence,
  unit = "km",
  onEase,
  onDismiss,
}: Props) {
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  return (
    <OfferRow
      title="Take this week easier?"
      sport="run"
      open={open}
      onOpenChange={setOpen}
    >
      <div>
        <p className="text-base text-foreground">
          {trigger === "harder_ratings" ? (
            <>
              You rated <span className="font-mono">{count}</span> of your last{" "}
              <span className="font-mono">{total}</span> rated runs harder than
              expected.
            </>
          ) : trigger === "pace_misses" ? (
            <>
              <span className="font-mono">{count}</span> of your last{" "}
              <span className="font-mono">{total}</span> judged tempo sessions
              were slower than their pace window.
            </>
          ) : (
            <>
              <span className="font-mono">{count}</span> of your last{" "}
              <span className="font-mono">{total}</span> comparable planned runs
              finished well short of their target. Time, conditions or tiredness
              could all play a part.
            </>
          )}
        </p>
        {evidence?.length ? (
          <Button
            variant="ghost"
            size="sm"
            className="-ml-[12px]"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "Hide runs" : "See runs"}
          </Button>
        ) : null}
        <Collapse open={expanded && Boolean(evidence?.length)}>
          {() => (
            <div className="pt-1">
              <p className="text-xs text-muted-foreground">
                Recorded less than{" "}
                <span className="font-mono">
                  {Math.round(SHORT_TARGET_RATIO * 100)}%
                </span>{" "}
                of the saved target. Tap a run to check its details.
              </p>
              <ul className="mt-1">
                {(evidence ?? []).map((run) => {
                  const amount = (value: number) =>
                    run.target.unit === "seconds"
                      ? formatDuration(value)
                      : distanceLabel(value, unit);
                  return (
                    <li key={run.id}>
                      <Link
                        to={`/run/${encodeURIComponent(run.id)}`}
                        className="flex flex-wrap justify-between items-center gap-2 min-h-11 rounded-lg text-sm row-divider focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span className="text-foreground">
                          {formatDayMonth(parseLocalDate(run.date))}
                        </span>
                        <span className="font-mono text-muted-foreground">
                          {amount(run.actual)} / {amount(run.target.value)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </Collapse>
      </div>
      <div className="space-y-2">
        <Button
          fullWidth
          onClick={() => {
            setOpen(false);
            onEase();
          }}
        >
          Review easier week
        </Button>
        <Button
          variant="outline"
          on="page"
          fullWidth
          onClick={() => {
            setOpen(false);
            onDismiss();
          }}
        >
          Not this week
        </Button>
      </div>
    </OfferRow>
  );
}
