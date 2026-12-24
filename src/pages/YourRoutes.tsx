import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import PageShell from "@/components/ui/PageShell";
import { BackButton } from "@/components/ui/BackButton";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/LoadingSkeleton";
import { RunIcon } from "@/components/icons/TroposIcons";
import RouteWall from "@/components/analytics/RouteWall";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useSavedRuns } from "@/hooks/useSavedRuns";
import { cameFromInApp } from "@/lib/backNavigation";
import { distanceIn, distanceUnitLabel } from "@/lib/distanceUnits";
import { routeShapePath } from "@/lib/routeShape";
import { isVolumeEligible } from "@/lib/runStatsEligibility";
import { joinFacts } from "@/utils/formatters";

/** Runs read at a time. A run's document holds its whole trace, so the page
 *  reads its latest sixty and asks before it reads more. */
const PAGE = 60;

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/**
 * `/history/routes`: every run's route as a shape, newest first (G-3). A
 * run with no trace is left out and counted in words, so the page never
 * reads as missing one.
 */
export default function YourRoutes() {
  const unit = useDistanceUnit();
  const navigate = useNavigate();
  const [latest, setLatest] = useState(PAGE);
  const { runs, settled, failed, refresh } = useSavedRuns({ latest });

  const { drawn, without, metres, longestId } = useMemo(() => {
    const counted = runs.filter(isVolumeEligible);
    const drawn = counted.filter(
      (run) => routeShapePath(run.routePreview ?? [], 36, 4) !== null
    );
    const longest = drawn.reduce<(typeof drawn)[number] | null>(
      (best, run) => (!best || run.distance > best.distance ? run : best),
      null
    );
    return {
      drawn,
      without: counted.length - drawn.length,
      metres: drawn.reduce((sum, run) => sum + run.distance, 0),
      longestId: longest?.id,
    };
  }, [runs]);

  const more = runs.length >= latest;
  const waiting = !settled && drawn.length === 0 && !failed;

  return (
    <PageShell
      title="Your routes"
      eyebrow={
        <BackButton
          to="/history?view=running"
          replace
          onClick={(event) => {
            if (!cameFromInApp()) return;
            event.preventDefault();
            navigate(-1);
          }}
          label="Progress"
          quiet
        />
      }
    >
      {failed && drawn.length === 0 ? (
        <ErrorState
          title="Routes unavailable"
          description="Your runs are safe. Check your connection and try again."
          retry={{ onClick: refresh }}
        />
      ) : waiting ? (
        <div role="status" aria-label="Loading routes" className="space-y-3">
          <Skeleton className="h-5 w-40" />
          <div className="grid grid-cols-3 gap-[8px]">
            {Array.from({ length: 9 }, (_, i) => (
              <Skeleton key={i} className="h-[150px] rounded-2xl" />
            ))}
          </div>
        </div>
      ) : drawn.length === 0 ? (
        <EmptyState
          icon={RunIcon}
          accent="hsl(var(--running))"
          headline="Your routes appear here"
          sub={
            without > 0
              ? `${plural(without, "run")} with no route so far. A run tracked outdoors draws its shape here.`
              : "Every outdoor run draws its shape. Runs from another app can be added in Settings."
          }
          action={
            without > 0
              ? undefined
              : {
                  label: "Add runs from another app",
                  href: "/settings/account",
                  variant: "neutral",
                }
          }
        />
      ) : (
        <div className="space-y-3">
          {settled && (
            <p className="text-sm text-muted-foreground">
              {joinFacts([
                `${more ? "Latest " : ""}${plural(drawn.length, "route")}`,
                `${Math.round(distanceIn(metres, unit)).toLocaleString()} ${distanceUnitLabel(unit)}`,
                without > 0 && `${plural(without, "run")} with no route`,
              ])}
            </p>
          )}
          <RouteWall
            runs={drawn}
            /* The longest yet is only known once every run is read. */
            longestId={settled && !more ? longestId : undefined}
            unit={unit}
          />
          {more && (
            <Button
              variant="secondary"
              on="page"
              fullWidth
              loading={!settled}
              onClick={() => setLatest((count) => count + PAGE)}
            >
              Show more
            </Button>
          )}
        </div>
      )}
    </PageShell>
  );
}
