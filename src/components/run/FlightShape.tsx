import { useMemo, useRef, type ComponentProps } from "react";
import { useOnFlightClock } from "@/hooks/useFlightClock";
import type { FlightClock } from "@/lib/flyover/clock";
import type { FlightPlace } from "@/lib/flyover/figures";
import type { Stretch } from "@/lib/flyover/moments";
import {
  flownParts,
  heightAt,
  outlineOf,
  SHAPE_AHEAD,
  SHAPE_LABELS,
  SHAPE_STEPS,
  SHAPE_TALL,
  shapeY,
  type RunShape,
  type ShapePart,
} from "@/lib/flyover/shape";

export interface FlightShapeProps {
  shape: RunShape;
  /** The fastest kilometre, drawn in gold. */
  best: Stretch | null;
  totalDistM: number;
  clock: FlightClock;
  now: () => FlightPlace;
  /** What makes it a slider, for a flight that can be moved. It is then
   *  drawn with a knob. */
  grip?: ComponentProps<"div">;
}

/** A part of the run as SVG paths, a step of the shape to a unit across:
 *  its outline, and what is under it. */
function pathsOf(shape: RunShape, from: number, to: number) {
  const x = (share: number) => (share * SHAPE_STEPS).toFixed(2);
  const line = `M${outlineOf(shape, from, to)
    .map(([share, y]) => `${x(share)},${y.toFixed(1)}`)
    .join("L")}`;
  return {
    line,
    area: `${line}L${x(to)},${SHAPE_TALL}L${x(from)},${SHAPE_TALL}Z`,
  };
}

function Outline({ shape, parts }: { shape: RunShape; parts: ShapePart[] }) {
  const rail = shape.kind === "rail";
  return (
    <svg
      viewBox={`0 0 ${SHAPE_STEPS} ${SHAPE_TALL}`}
      preserveAspectRatio="none"
      className="absolute inset-0 size-full"
    >
      {parts.map(({ from, to, color, line, area }) => {
        const paths = pathsOf(shape, from, to);
        return (
          <g key={from}>
            {!rail && <path d={paths.area} fill={color} fillOpacity={area} />}
            <path
              d={paths.line}
              fill="none"
              stroke={color}
              strokeOpacity={line}
              strokeWidth={rail ? 6 : line < 1 ? 1.5 : 2.5}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        );
      })}
    </svg>
  );
}

/**
 * The run as a shape along the foot of its flight, filling in the colours of
 * its line: how high it went or, where it was flat, how fast. It is drawn
 * once. What has been flown is a second drawing over the first, uncovered
 * by two moves the compositor makes, so a frame of it costs no layout.
 */
export default function FlightShape({
  shape,
  best,
  totalDistM,
  clock,
  now,
  grip,
}: FlightShapeProps) {
  const cover = useRef<HTMLDivElement>(null);
  const drawing = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  useOnFlightClock(clock, () => {
    const share = now().progress;
    const move = (node: HTMLElement | null, to: string) => {
      if (node) node.style.transform = to;
    };
    move(cover.current, `translateX(${(share - 1) * 100}%)`);
    move(drawing.current, `translateX(${(1 - share) * 100}%)`);
    move(place.current, `translateX(${share * 100}%)`);
    move(knob.current, `translateY(${shapeY(heightAt(shape, share))}px)`);
  });
  const [ahead, flown] = useMemo(
    () => [
      [
        {
          from: 0,
          to: 1,
          color: "hsl(var(--stage-foreground))",
          ...SHAPE_AHEAD,
        },
      ],
      flownParts(best, totalDistM),
    ],
    [best, totalDistM]
  );
  return (
    <div className="w-full">
      <p
        aria-hidden="true"
        className="min-h-[16px] text-xs/[1.33] font-medium text-stage-muted [@container_flight_(max-height:26.5rem)]:hidden"
      >
        {SHAPE_LABELS[shape.kind]}
      </p>
      <div {...grip} className={grip?.className} style={{ height: SHAPE_TALL }}>
        <div aria-hidden="true" className="relative size-full">
          <Outline shape={shape} parts={ahead} />
          <div
            ref={cover}
            className="absolute inset-0 overflow-hidden will-change-transform"
          >
            <div
              ref={drawing}
              className="absolute inset-0 will-change-transform"
            >
              <Outline shape={shape} parts={flown} />
            </div>
          </div>
          {grip && (
            // As wide as the shape, so a share of the run is a share of its
            // own width, and carried in from the left: at the run's end it
            // would otherwise reach a screen past the right edge.
            <div
              ref={place}
              className="absolute inset-y-0 right-full w-full will-change-transform"
            >
              <span className="absolute inset-y-0 left-full w-[1.5px] -translate-x-1/2 bg-stage-foreground/70" />
              <span ref={knob} className="absolute top-0 left-full">
                <span className="absolute -top-[7px] -left-[7px] size-[14px] rounded-full bg-stage-foreground ring-[3px] ring-running" />
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
