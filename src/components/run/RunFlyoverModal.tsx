import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  planFlight,
  type FlownRun,
  type PlannedFlight,
} from "@/lib/flyover/flight";
import { flightFigures, saidWhen } from "@/lib/flyover/figures";
import { flightFigureScale } from "@/lib/runFlyover";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import { distanceValue } from "@/lib/runLabels";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useDarkStage } from "@/hooks/useDarkStage";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useFlightPlayer } from "@/hooks/useFlightPlayer";
import { useFlightVideo } from "@/hooks/useFlightVideo";
import { useBackDismiss } from "@/lib/backDismiss";
import { cn } from "@/lib/utils";
import FinishFlightHud from "@/components/run/FinishFlightHud";
import FlightShape from "@/components/run/FlightShape";
import PlayerHud, { type FlyoverGhost } from "@/components/run/PlayerHud";

/** The flyover as a run's finish opens on it (`useFinishFlight`): it plays
 *  once, under the finish's own words, and ends on Save run. */
export interface FlyoverFinish {
  /** The map is drawn and the flight is starting. */
  onReady: () => void;
  onSave: () => void;
}

interface RunFlyoverModalProps extends FlownRun {
  title: string;
  onClose: () => void;
  /** The ghost, raced along the line as a faded dot with the gap in the
   *  HUD. Never drawn into the exported video: a video is made to be
   *  shared, and nobody else sees your ghost (Run32 call 4). */
  ghost?: FlyoverGhost | null;
  finish?: FlyoverFinish;
}

/**
 * Full-screen interactive MapLibre 3D Flyover replay for any outdoor run.
 *
 * Flies the run over its own city and hills in the light it was run in, on
 * a film planned before it plays (`flyover/shots.ts`): down out of the whole
 * route, along it at the pace they ran, slower and closer at its fastest
 * kilometre, and up over the whole of it again. Its words say the distance
 * counting up, the time, pace and climb so far, and each kilometre's own
 * time as it is passed (`PlayerHud`), with the run's shape to move it by. It
 * starts when the map has drawn.
 *
 * With `finish` it is the flight a run's finish opens on: the same words
 * with no player (`FinishFlightHud`), and Share video and Save run where it
 * lands.
 *
 * Under Reduce Motion, opens directly on the whole route at rest, with the
 * full line drawn and the runner moved by hand.
 *
 * The clock (`flyover/clock.ts`) is where the film is. The map and every
 * figure follow it directly (`useFlightPlayer`), and React draws only what
 * happens: playing, landing, a caption.
 *
 * With a ghost (Run32), a faded dot races along the line where your past
 * run was at the same moment, and the HUD says how far apart you were
 * ("12 s ahead of your best"). It is left out while a video is made.
 */
export default function RunFlyoverModal({
  points,
  distanceM,
  durationSec,
  avgPaceSecPerKm,
  climbM,
  unit,
  splits,
  ...rest
}: RunFlyoverModalProps) {
  const reducedMotion = useReducedMotion();
  /* The run as it stood when this opened. The page under it works its
     points out again on every render, and a new array here would build the
     map again and start the flight over. */
  const [flight] = useState(() =>
    planFlight(
      {
        points,
        distanceM,
        durationSec,
        avgPaceSecPerKm,
        climbM,
        unit,
        splits,
      },
      { finish: rest.finish !== undefined, still: reducedMotion }
    )
  );
  return flight && <Flyover flight={flight} still={reducedMotion} {...rest} />;
}

function Flyover({
  flight,
  still,
  onClose,
  title,
  ghost = null,
  finish,
}: Omit<RunFlyoverModalProps, keyof FlownRun> & {
  flight: PlannedFlight;
  /** Reduce Motion. */
  still: boolean;
}) {
  const { track, clock, now, run } = flight;
  const dialogRef = useFocusTrap<HTMLDivElement>(
    true,
    finish ? "overlay" : "first"
  );
  useDarkStage();

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const player = useFlightPlayer({
    flight,
    stageRef: dialogRef,
    containerRef: mapContainerRef,
    finish: finish !== undefined,
    still,
    ghost: ghost?.race ?? null,
    onDrawn: () => finish?.onReady(),
    onFail: () => close(),
  });
  const { phase } = player;
  const caption = useSyncExternalStore(clock.subscribe, () =>
    flight.caption(phase === "paused")
  );
  const when = saidWhen(run.points, finish !== undefined);

  const { video, share, cancel, drop } = useFlightVideo({
    title,
    player,
    // Its own foot says how it went (`FinishFlightHud`): a toast there
    // would stand over Save run.
    quiet: finish !== undefined,
    // The same clip whichever flight asks for it, in the finish's words.
    words: () => {
      const at = now();
      return {
        title,
        caption: flight.caption(false),
        distanceValue: distanceValue(at.distM, run.unit, 2),
        distanceUnit: distanceUnitLabel(run.unit),
        figureScale: flightFigureScale(
          distanceValue(track.totalDistM, run.unit, 2)
        ),
        figures: flightFigures(run, "average").map(({ say, label }) => ({
          figure: say(at),
          label,
        })),
        progress: at.progress,
      };
    },
  });

  // Closing stops a video being made, which nobody is waiting for now.
  const close = useCallback(() => {
    drop();
    onClose();
  }, [drop, onClose]);
  useBackDismiss(true, close);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  // Full-bleed MapLibre 3D stage, up out of the dark once it has drawn.
  const mapStage = (
    <div
      className={cn(
        "absolute inset-0 transition-opacity duration-500 motion-reduce:transition-none",
        player.ready ? "opacity-100" : "opacity-0"
      )}
    >
      <div
        ref={mapContainerRef}
        data-map-theme="dark"
        // The map alone: its credit can always be opened.
        className={cn(
          "size-full",
          player.handsOff &&
            "[&_.maplibregl-canvas-container]:pointer-events-none"
        )}
        {...player.hands}
      />
    </div>
  );

  if (finish) {
    return (
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`${title}, your route`}
        data-testid="finish-flight"
        className="fixed inset-0 z-50 flex flex-col [container:flight/size] bg-stage text-stage-foreground outline-none pl-[var(--safe-left)] pr-[var(--safe-right)]"
      >
        {mapStage}
        <FinishFlightHud
          title={title}
          when={when}
          run={run}
          clock={clock}
          now={now}
          caption={caption}
          shape={
            <FlightShape
              shape={flight.shape}
              best={flight.best}
              totalDistM={track.totalDistM}
              clock={clock}
              now={now}
            />
          }
          landed={phase === "landed"}
          video={video}
          onVideo={share}
          onCancelVideo={cancel}
          onLeave={close}
          onSave={() => {
            drop();
            finish.onSave();
          }}
        />
      </div>
    );
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${title} 3D flyover`}
      data-testid="run-flyover-modal"
      className="fixed inset-0 z-50 flex flex-col [container:flight/size] bg-stage text-stage-foreground pl-[var(--safe-left)] pr-[var(--safe-right)]"
    >
      {mapStage}
      <PlayerHud
        title={title}
        when={when}
        flight={flight}
        player={player}
        caption={caption}
        ghost={ghost}
        still={still}
        video={video}
        onVideo={share}
        onCancelVideo={cancel}
        onClose={close}
      />
    </div>
  );
}
