import { Suspense, useState } from "react";
import type { GPSPoint } from "@/lib/gps";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { useDarkStage } from "@/hooks/useDarkStage";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { createFlightClock } from "@/lib/flyover/clock";
import type { FlightSplit } from "@/lib/flyover/moments";
import { lazyRetry } from "@/lib/lazyRetry";
import OptionalSummaryBoundary from "@/components/OptionalSummaryBoundary";
import FinishFlightHud from "@/components/run/FinishFlightHud";

const RunFlyoverModal = lazyRetry(
  () => import("@/components/run/RunFlyoverModal"),
  { reloadOnChunkError: false }
);

type FlightRun = {
  title: string;
  distanceM: number;
  durationSec: number;
  avgPaceSecPerKm: number;
  climbM: number;
  unit: DistanceUnit;
  onLeave: () => void;
  onSave: () => void;
};

interface FinishFlightProps extends FlightRun {
  /** The route with its private parts cut out; null while they are read. */
  points: GPSPoint[] | null;
  /** Its whole laps in `unit`, as its page lists them. */
  splits?: readonly FlightSplit[];
  onReady: () => void;
}

const nothing = () => {};
const atTheStart = () => ({
  progress: 0,
  distM: 0,
  elapsedSec: 0,
  climbShare: 0,
});

/** The stage before there is a map: the flight's own words, at nought. */
function FlightWaiting(run: FlightRun) {
  const ref = useFocusTrap<HTMLDivElement>(true, "overlay");
  const [clock] = useState(() => createFlightClock());
  useDarkStage();
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`${run.title}, your route`}
      data-testid="finish-flight"
      className="fixed inset-0 z-50 flex flex-col bg-stage text-stage-foreground outline-none pl-[var(--safe-left)] pr-[var(--safe-right)]"
    >
      <FinishFlightHud
        {...run}
        clock={clock}
        now={atTheStart}
        landed={false}
        video={{ state: "none" }}
        onVideo={nothing}
        onCancelVideo={nothing}
      />
    </div>
  );
}

/**
 * The flight a run's finish opens on. The dark stage is up in the finish's
 * first frame, with the run's name, 0.00 and Skip, so nothing ever slides
 * in over a button being tapped; the map comes up out of the dark behind
 * them when it has drawn. A flight that cannot load or draw gives way to
 * the finish.
 */
export default function FinishFlight({
  points,
  splits,
  onReady,
  ...run
}: FinishFlightProps) {
  if (!points) return <FlightWaiting {...run} />;
  const { climbM, onLeave, onSave, ...flown } = run;
  return (
    <OptionalSummaryBoundary onFail={onLeave}>
      <Suspense fallback={<FlightWaiting {...run} />}>
        <RunFlyoverModal
          {...flown}
          points={points}
          splits={splits}
          onClose={onLeave}
          finish={{ climbM, onReady, onSave }}
        />
      </Suspense>
    </OptionalSummaryBoundary>
  );
}
