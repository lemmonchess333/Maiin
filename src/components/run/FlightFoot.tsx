import { useRef, type CSSProperties, type ReactNode } from "react";
import FlightCaptionLine from "@/components/run/FlightCaptionLine";
import FlightText from "@/components/run/FlightText";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import type { FlightClock } from "@/lib/flyover/clock";
import {
  flightFigures,
  type Figure,
  type FlightPlace,
  type RunTotals,
} from "@/lib/flyover/figures";
import type { FlightCaption } from "@/lib/flyover/moments";
import { useOnFlightClock } from "@/hooks/useFlightClock";
import { flightFigureScale } from "@/lib/runFlyover";
import { distanceValue } from "@/lib/runLabels";
import { cn } from "@/lib/utils";

interface FlightFootProps {
  run: RunTotals;
  /** The figures follow these, not a render: see `FlightText`. */
  clock: FlightClock;
  now: () => FlightPlace;
  caption: FlightCaption | null;
  /** The pace of the run so far, or of the place the flight has got to. */
  pace: "average" | "now";
  /** The distance's size, as a share of the largest there is. */
  scale?: number;
  /** When there is no room for all the figures under the distance, which the
   *  run's page has too, and how many of them stay. */
  givesWay: string;
  stays?: number;
  /** Over the caption, where there is a ghost to speak of. */
  above?: ReactNode;
  /** What comes under the figures: the timeline, or what to do next. */
  children: ReactNode;
}

/** Dark enough at the caption for gold on the palest walls, and darker as
 *  the words get smaller. It fades in over the padding. */
const SCRIM = `linear-gradient(transparent, ${[
  "0.68) 56px",
  "0.86) 180px",
  "0.94)",
]
  .map((stop) => `hsl(var(--stage) / ${stop}`)
  .join(", ")})`;

/** One of the figures under the distance. It fades in where it has something
 *  to say, in room kept for it, so none of the others move. */
function RunningFigure({
  figure: { say, shown, label },
  clock,
  now,
  className,
}: Pick<FlightFootProps, "clock" | "now"> & {
  figure: Figure;
  className: string | false;
}) {
  const ref = useRef<HTMLLIElement>(null);
  useOnFlightClock(clock, () => {
    const opacity = String(shown(now()));
    if (ref.current && ref.current.style.opacity !== opacity)
      ref.current.style.opacity = opacity;
  });
  return (
    <li ref={ref} className={cn("whitespace-nowrap", className)}>
      <FlightText
        clock={clock}
        say={() => say(now())}
        className="font-mono font-bold tabular-nums text-stage-foreground"
      />{" "}
      {label}
    </li>
  );
}

/**
 * The foot of a flight, the same in the finish and in the player: what is
 * worth saying, the distance counting up as the screen's one figure, and
 * the time, pace and climb that go with it.
 *
 * Gaps and margins are in px: the largest text on the smallest phone fills
 * the screen with words, and rem gaps growing with them pushed Save run off
 * its foot. What gives way there is asked of the dialog's height in the
 * reader's own text size (`flight` is its container): a media query's rem
 * knows nothing of that.
 */
export default function FlightFoot({
  run,
  clock,
  now,
  caption,
  pace,
  scale = 1,
  givesWay,
  stays = 1,
  above,
  children,
}: FlightFootProps) {
  const { distanceM, unit } = run;
  return (
    <div
      data-flight-foot
      className="pointer-events-none relative z-10 mt-auto px-[16px] pt-[56px] pb-[calc(var(--safe-bottom)+16px)]"
      style={{ backgroundImage: SCRIM }}
    >
      {above}
      <FlightCaptionLine caption={caption} />
      <p className="flex flex-wrap items-baseline gap-x-[8px] text-stage-foreground">
        <FlightText
          clock={clock}
          say={() => distanceValue(now().distM, unit, 2)}
          data-testid="flight-distance"
          className="ds-display-figure"
          style={
            {
              "--display-scale":
                scale * flightFigureScale(distanceValue(distanceM, unit, 2)),
            } as CSSProperties
          }
        />{" "}
        <span className="text-xl font-bold">{distanceUnitLabel(unit)}</span>
      </p>
      <ul className="mt-[6px] flex flex-wrap gap-x-[24px] text-base text-stage-muted">
        {flightFigures(run, pace).map((figure, i) => (
          <RunningFigure
            key={figure.label}
            figure={figure}
            clock={clock}
            now={now}
            className={i >= stays && givesWay}
          />
        ))}
      </ul>
      {children}
    </div>
  );
}
