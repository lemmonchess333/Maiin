import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Compass,
  Map as MapIcon,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Video,
  X,
} from "lucide-react";
import {
  planFlight,
  type FlownRun,
  type PlannedFlight,
} from "@/lib/flyover/flight";
import { flightFigureScale } from "@/lib/runFlyover";
import { gapWords, type GhostChoice, type GhostRace } from "@/lib/runGhost";
import { distanceUnitLabel, paceUnitLabel } from "@/lib/distanceUnits";
import { distanceValue, elevationLabel, paceMinSec } from "@/lib/runLabels";
import { formatClock } from "@/utils/formatters";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useDarkStage } from "@/hooks/useDarkStage";
import { useFocusTrap } from "@/hooks/useFocusTrap";
import { useFlightPlayer } from "@/hooks/useFlightPlayer";
import { useFlightVideo } from "@/hooks/useFlightVideo";
import { useBackDismiss } from "@/lib/backDismiss";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import FinishFlightHud from "@/components/run/FinishFlightHud";
import FlightText from "@/components/run/FlightText";
import FlightTimeline from "@/components/run/FlightTimeline";

/** The ghost in the flyover (Run32): a past run of yours on this route
 *  or an earlier edition of the same catalogue race. */
export interface FlyoverGhost {
  race: Pick<GhostRace, "at">;
  choice: GhostChoice;
  /** Switches between your best and last time; absent when they are the
   *  same run. */
  onSwitch?: () => void;
}

/** The flyover as a run's finish opens on it (`useFinishFlight`): it plays
 *  once, under the finish's own words, and ends on Save run. */
export interface FlyoverFinish {
  /** The run's climb, metres; none without one. */
  climbM: number;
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
 * kilometre, and up over the whole of it again. With live distance, clock,
 * pace and height, three speeds, the camera to send up or to take in hand,
 * and a timeline to scrub. It starts when the map has drawn.
 *
 * With `finish` it is the flight a run's finish opens on: no player, the
 * distance counting up as the screen's figure (`FinishFlightHud`), and
 * Share video and Save run where it lands.
 *
 * Under Reduce Motion, opens directly on the whole route at rest, with the
 * full line drawn and the runner moved by hand.
 *
 * The clock (`flyover/clock.ts`) is where the film is. The map and every
 * figure follow it directly (`useFlightPlayer`), and React draws only what
 * happens: playing, landing, a split.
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
      { points, distanceM, durationSec, avgPaceSecPerKm, unit, splits },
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
  const { track, clock, now, lapPassed } = flight;
  const { avgPaceSecPerKm, unit } = flight.run;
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
  const { phase, camera, speed } = player;
  const landed = phase === "landed";
  const unitWord = distanceUnitLabel(unit);
  const splitBadge = useSyncExternalStore(clock.subscribe, lapPassed);

  const { video, share, cancel, drop } = useFlightVideo({
    title,
    player,
    // Its own foot says how it went (`FinishFlightHud`): a toast there
    // would stand over Save run.
    quiet: finish !== undefined,
    words: () => {
      const at = now();
      return {
        title,
        distanceValue: distanceValue(at.distM, unit, 2),
        distanceUnit: unitWord,
        figureScale: flightFigureScale(
          distanceValue(track.totalDistM, unit, 2)
        ),
        elapsedClock: formatClock(Math.round(at.elapsedSec)),
        // The finish's clip says what its flight says: the run's own pace
        // and the climb so far. The player's follows the runner.
        paceText: `${paceMinSec(finish ? avgPaceSecPerKm : at.paceSecPerKm, unit)} ${paceUnitLabel(unit)}`,
        elevationText: finish
          ? finish.climbM >= 1
            ? `${elevationLabel(finish.climbM * at.climbShare, unit)} up`
            : undefined
          : track.hasAltitude && at.altitude != null
            ? elevationLabel(Math.round(at.altitude), unit)
            : undefined,
        splitLabel: lapPassed() ? `${lapPassed()} ${unitWord} split` : null,
        progress: at.progress,
      };
    },
  });
  const recording = video.state === "making";
  const playing = phase === "flying" || phase === "loading";
  /** The camera's button says what it does. */
  const goesUp = still || landed || camera === "follow";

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
        className="fixed inset-0 z-50 flex flex-col bg-stage text-stage-foreground outline-none pl-[var(--safe-left)] pr-[var(--safe-right)]"
      >
        {mapStage}
        <FinishFlightHud
          title={title}
          unit={unit}
          distanceM={track.totalDistM}
          avgPaceSecPerKm={avgPaceSecPerKm}
          climbM={finish.climbM}
          clock={clock}
          now={now}
          landed={landed}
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
      className="fixed inset-0 z-50 flex flex-col bg-stage text-stage-foreground pl-[var(--safe-left)] pr-[var(--safe-right)]"
    >
      {mapStage}

      {/* Top HUD scrim + live ticking metrics */}
      <div
        data-flight-head
        className="pointer-events-none relative z-10 bg-gradient-to-b from-stage/70 via-stage/55 via-70% to-transparent px-4 pt-[calc(var(--safe-top)+12px)] pb-8"
      >
        <div className="pointer-events-auto flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-stage-foreground">
              3D Flyover
            </p>
            <h2 className="truncate text-base font-bold text-stage-foreground">
              {title}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {video.state === "making" ? (
              <>
                <span
                  data-testid="flyover-export-progress"
                  aria-live="polite"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-running/12 px-3 text-xs font-semibold text-stage-foreground ring-1 ring-running/50"
                >
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-full bg-running"
                  />
                  Recording{" "}
                  <span className="font-mono tabular-nums">
                    {video.percent}%
                  </span>
                </span>
                <Button
                  variant="ghost"
                  onClick={cancel}
                  className="bg-black/45 hover:bg-black/65 text-stage-foreground"
                >
                  Cancel
                </Button>
              </>
            ) : video.state === "ready" ? (
              <Button
                variant="sport"
                leftIcon={<Share2 className="size-4" />}
                onClick={share}
              >
                Share video
              </Button>
            ) : video.state === "offered" ? (
              <Button
                variant="ghost"
                disabled={phase === "loading"}
                leftIcon={<Video className="size-4" />}
                onClick={share}
                className="bg-black/45 hover:bg-black/65 text-stage-foreground"
              >
                Export
              </Button>
            ) : null}
            <IconButton
              aria-label="Close flyover"
              variant="ghost"
              icon={<X className="size-5 text-stage-foreground" />}
              onClick={close}
              className="shrink-0 bg-black/45 hover:bg-black/65 text-stage-foreground"
            />
          </div>
        </div>

        {/* Live ticking stats */}
        <div
          data-testid="flyover-hud"
          className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"
        >
          <p className="text-2xl font-extrabold font-figure tabular-nums text-stage-foreground">
            <FlightText
              clock={clock}
              say={() => distanceValue(now().distM, unit)}
            />{" "}
            <span className="font-sans text-sm font-semibold">{unitWord}</span>
          </p>
          <div className="flex items-center gap-3 text-xs text-stage-foreground">
            <FlightText
              clock={clock}
              say={() => formatClock(Math.round(now().elapsedSec))}
              className="font-mono tabular-nums font-semibold"
            />
            <FlightText
              clock={clock}
              say={() =>
                `${paceMinSec(now().paceSecPerKm, unit)} ${paceUnitLabel(unit)}`
              }
              className="font-mono tabular-nums"
            />
            {track.hasAltitude && (
              <FlightText
                clock={clock}
                say={() => {
                  const { altitude } = now();
                  return altitude == null
                    ? ""
                    : elevationLabel(Math.round(altitude), unit);
                }}
                className="font-mono tabular-nums"
              />
            )}
          </div>
        </div>

        {/* The ghost (Run32): how far apart you were, and the switch
            between your best and last time. */}
        {ghost && !recording && (
          <div
            data-testid="flyover-ghost"
            className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
          >
            <p className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-stage-foreground">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full bg-running/45 ring-1 ring-stage-foreground/60"
              />
              <FlightText
                clock={clock}
                say={() =>
                  gapWords(ghost.race.at(now().clockMs).gapSec, ghost.choice)
                }
                className="font-mono tabular-nums"
              />
            </p>
            {ghost.onSwitch && (
              <Button
                variant="ghost"
                onClick={() => {
                  haptic("select");
                  ghost.onSwitch?.();
                }}
                className="pointer-events-auto bg-black/45 hover:bg-black/65 text-stage-foreground"
              >
                {ghost.choice === "best" ? "Race last time" : "Race your best"}
              </Button>
            )}
          </div>
        )}

        {/* Transient split milestone callout as runner crosses each km/mi */}
        {splitBadge !== null && (
          <div className="mt-2">
            <span
              data-testid="flyover-split-pill"
              className="inline-flex items-center gap-1 rounded-full bg-running/12 px-2.5 py-0.5 text-xs font-semibold text-stage-foreground ring-1 ring-running/50"
            >
              <span className="font-mono tabular-nums">
                {splitBadge} {unitWord}
              </span>{" "}
              split
            </span>
          </div>
        )}
      </div>

      {/* Bottom control dock */}
      <div
        data-flight-foot
        className="relative z-10 mt-auto bg-gradient-to-t from-black/85 via-black/55 to-transparent px-4 pt-10 pb-[calc(env(safe-area-inset-bottom)+16px)]"
      >
        {/* Interactive timeline scrubber */}
        <FlightTimeline
          clock={clock}
          now={now}
          totalDistM={track.totalDistM}
          unit={unit}
          disabled={recording}
          onHold={player.pause}
          onSeek={player.seek}
        />

        {/* Playback controls. Under Reduce Motion nothing plays, and the
            one camera there is brings back the whole route. */}
        <div className="mt-1 flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            disabled={recording}
            onClick={() => {
              haptic("select");
              player.toggleCamera();
            }}
            leftIcon={
              goesUp ? (
                <MapIcon className="size-4" />
              ) : (
                <Compass className="size-4" />
              )
            }
            className="whitespace-nowrap px-3 text-stage-foreground hover:bg-stage-foreground/10"
          >
            {goesUp ? "Overview" : "Follow"}
          </Button>

          {!still && (
            <Button
              variant="sport"
              disabled={recording}
              onClick={() => {
                haptic("select");
                player.togglePlay();
              }}
              leftIcon={
                landed ? (
                  <RotateCcw className="size-4" />
                ) : playing ? (
                  <Pause className="size-4" />
                ) : (
                  <Play className="size-4" />
                )
              }
              className="px-6"
            >
              {landed ? "Replay" : playing ? "Pause" : "Play"}
            </Button>
          )}

          {!still && (
            <Button
              variant="ghost"
              disabled={recording}
              aria-label={`Playback speed ${speed}x`}
              onClick={() => {
                haptic("select");
                player.changeSpeed();
              }}
              className="min-w-[56px] font-mono tabular-nums text-stage-foreground hover:bg-stage-foreground/10"
            >
              {speed}×
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
