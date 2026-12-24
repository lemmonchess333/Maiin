import { useRef, type CSSProperties } from "react";
import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import FlightText from "@/components/run/FlightText";
import { useOnFlightClock } from "@/hooks/useFlightClock";
import {
  distanceUnitLabel,
  elevationUnitLabel,
  paceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import { distanceValue, elevationLabel, paceMinSec } from "@/lib/runLabels";
import { LINE } from "@/lib/flyover/light";
import type { FlightClock } from "@/lib/flyover/clock";
import { flightFigureScale, type FlyoverSample } from "@/lib/runFlyover";
import { formatClock } from "@/utils/formatters";

/** The clip as the flight's end offers it: not offered here, there to be
 *  asked for, being made, or made and waiting for the tap that shares it. */
export type FlightVideo =
  | { state: "none" }
  | { state: "offered" }
  | { state: "making"; percent: number }
  | { state: "ready" };

/** Where the flight has got to, and what of the run had been done by there. */
export type FlightMoment = Pick<
  FlyoverSample,
  "progress" | "distM" | "elapsedSec" | "climbShare"
>;

interface FinishFlightHudProps {
  title: string;
  unit: DistanceUnit;
  /** The run's own totals: what the count lands on. */
  distanceM: number;
  avgPaceSecPerKm: number;
  climbM: number;
  /** The figures follow these, not a render: see `FlightText`. */
  clock: FlightClock;
  now: () => FlightMoment;
  /** The flight has landed: Skip gives way to what comes next. */
  landed: boolean;
  video: FlightVideo;
  onVideo: () => void;
  onCancelVideo: () => void;
  /** To the finish screen: skipping the flight, or after it. */
  onLeave: () => void;
  onSave: () => void;
}

/** The bar fills in the run's own line: coral, warming to where it is. */
const BAR_FILL = `linear-gradient(90deg, ${LINE.trail}, ${LINE.tail})`;

function FlightBar({
  clock,
  now,
}: Pick<FinishFlightHudProps, "clock" | "now">) {
  const fill = useRef<HTMLSpanElement>(null);
  useOnFlightClock(clock, () => {
    if (fill.current)
      fill.current.style.transform = `scaleX(${now().progress})`;
  });
  return (
    <span
      aria-hidden="true"
      className="h-1.5 w-full overflow-hidden rounded-full bg-stage-foreground/20"
    >
      <span
        ref={fill}
        className="block size-full origin-left rounded-full"
        style={{ backgroundImage: BAR_FILL }}
      />
    </span>
  );
}

/**
 * What stands over the flight that opens a run's finish: the run's name and
 * a way out at the top, and at the foot the distance counting up as the
 * screen's one figure. Landed, the progress bar gives its place to the two
 * things to do next, so nothing above it moves.
 *
 * Gaps and margins are in px: the largest text on the smallest phone fills
 * the screen with words, and rem gaps growing with them pushed Save run off
 * its foot.
 */
export default function FinishFlightHud({
  title,
  unit,
  distanceM,
  avgPaceSecPerKm,
  climbM,
  clock,
  now,
  landed,
  video,
  onVideo,
  onCancelVideo,
  onLeave,
  onSave,
}: FinishFlightHudProps) {
  const finalText = distanceValue(distanceM, unit, 2);
  const stats = [
    {
      say: () => formatClock(Math.round(now().elapsedSec)),
      label: "time",
    },
    ...(avgPaceSecPerKm > 0
      ? [
          {
            say: () => paceMinSec(avgPaceSecPerKm, unit),
            label: paceUnitLabel(unit),
          },
        ]
      : []),
    ...(climbM >= 1
      ? [
          {
            say: () => elevationLabel(climbM * now().climbShare, unit, false),
            label: `${elevationUnitLabel(unit)} up`,
          },
        ]
      : []),
  ];
  return (
    <>
      <div className="pointer-events-none relative z-10 flex items-start justify-between gap-3 bg-gradient-to-b from-stage/65 via-stage/55 via-60% to-transparent px-[16px] pt-[calc(var(--safe-top)+12px)] pb-[48px]">
        <h2
          dir="auto"
          className="flex min-h-[44px] min-w-0 items-center text-base font-bold text-stage-foreground"
        >
          <span className="line-clamp-2">{title}</span>
        </h2>
        <Button
          variant="ghost"
          onClick={onLeave}
          className="pointer-events-auto shrink-0 bg-stage/65 text-stage-foreground hover:bg-stage/80"
        >
          {landed ? "Details" : "Skip"}
        </Button>
      </div>

      <div
        data-flight-foot
        className="pointer-events-none relative z-10 mt-auto bg-gradient-to-t from-stage via-stage/90 to-transparent px-[16px] pt-[80px] pb-[calc(var(--safe-bottom)+16px)]"
      >
        <p className="flex flex-wrap items-baseline gap-x-[8px] text-stage-foreground">
          <FlightText
            clock={clock}
            say={() => distanceValue(now().distM, unit, 2)}
            data-testid="flight-distance"
            className="ds-display-figure"
            style={
              {
                "--display-scale": flightFigureScale(finalText),
              } as CSSProperties
            }
          />
          <span className="text-xl font-bold">{distanceUnitLabel(unit)}</span>
        </p>
        <ul className="mt-[8px] flex flex-wrap gap-x-[24px] text-base text-stage-muted">
          {stats.map(({ say, label }) => (
            <li key={label} className="whitespace-nowrap">
              <FlightText
                clock={clock}
                say={say}
                className="font-mono font-bold tabular-nums text-stage-foreground"
              />{" "}
              {label}
            </li>
          ))}
        </ul>
        <div className="mt-[16px] flex min-h-[48px] flex-wrap items-center gap-[12px]">
          {video.state === "making" ? (
            <>
              <p
                role="status"
                className="min-w-0 flex-1 text-base text-stage-foreground"
              >
                Making your video{" "}
                <span className="font-mono tabular-nums">{video.percent}%</span>
              </p>
              <Button
                variant="ghost"
                onClick={onCancelVideo}
                className="pointer-events-auto bg-stage-foreground/15 text-stage-foreground hover:bg-stage-foreground/25"
              >
                Cancel
              </Button>
            </>
          ) : landed ? (
            <>
              <span role="status" className="sr-only">
                {video.state === "ready" ? "Your video is ready to share." : ""}
              </span>
              {video.state !== "none" && (
                <Button
                  variant="ghost"
                  leftIcon={<Share2 className="size-4" aria-hidden="true" />}
                  onClick={onVideo}
                  className="pointer-events-auto min-w-fit flex-1 bg-stage-foreground/15 text-stage-foreground hover:bg-stage-foreground/25"
                >
                  Share video
                </Button>
              )}
              <Button
                variant="neutral"
                onClick={onSave}
                className="pointer-events-auto min-w-fit flex-1 bg-stage-foreground text-stage hover:bg-stage-foreground/90"
              >
                Save run
              </Button>
            </>
          ) : (
            <FlightBar clock={clock} now={now} />
          )}
        </div>
      </div>
    </>
  );
}
