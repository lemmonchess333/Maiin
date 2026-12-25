import { Suspense, useState } from "react";
import type { GPSPoint } from "@/lib/gps";
import { useDarkStage } from "@/hooks/useDarkStage";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { createFlightClock } from "@/lib/flyover/clock";
import type { FlightPlace, RunTotals } from "@/lib/flyover/figures";
import type { FlightSplit } from "@/lib/flyover/moments";
import { lazyRetry } from "@/lib/lazyRetry";
import OptionalSummaryBoundary from "@/components/OptionalSummaryBoundary";
import FinishFlightHud from "@/components/run/FinishFlightHud";

const RunFlyoverModal = lazyRetry(
  () => import("@/components/run/RunFlyoverModal"),
  { reloadOnChunkError: false }
);

interface WayOut {
  title: string;
  onLeave: () => void;
  onSave: () => void;
}

interface FinishFlightProps extends WayOut, RunTotals {
  durationSec: number;
  /** The route with its private parts cut out; null while they are read. */
  points: GPSPoint[] | null;
  /** Its whole laps in `unit`, as its page lists them. */
  splits?: readonly FlightSplit[];
  onReady: () => void;
}

const nothing = () => {};
const atTheStart = (): FlightPlace => ({
  progress: 0,
  distM: 0,
  elapsedSec: 0,
  climbShare: 0,
  paceSecPerKm: 0,
});

/** The stage before there is a map: the flight's own words, at nought. */
function FlightWaiting({ run, ...way }: WayOut & { run: RunTotals }) {
  const ref = useFocusTrap<HTMLDivElement>(true, "overlay");
  const [clock] = useState(() => createFlightClock());
  useDarkStage();
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`${way.title}, your route`}
      data-testid="finish-flight"
      className="fixed inset-0 z-50 flex flex-col [container:flight/size] bg-stage text-stage-foreground outline-none pl-[var(--safe-left)] pr-[var(--safe-right)]"
    >
      <FinishFlightHud
        {...way}
        run={run}
        when={null}
        caption={null}
        shape={null}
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
  durationSec,
  title,
  onReady,
  onLeave,
  onSave,
  ...run
}: FinishFlightProps) {
  const waiting = (
    <FlightWaiting run={run} title={title} onLeave={onLeave} onSave={onSave} />
  );
  if (!points) return waiting;
  return (
    <OptionalSummaryBoundary onFail={onLeave}>
      <Suspense fallback={waiting}>
        <RunFlyoverModal
          {...run}
          title={title}
          points={points}
          durationSec={durationSec}
          splits={splits}
          onClose={onLeave}
          finish={{ onReady, onSave }}
        />
      </Suspense>
    </OptionalSummaryBoundary>
  );
}
