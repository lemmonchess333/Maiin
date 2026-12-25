import { useMemo, useRef, type ComponentProps } from "react";
import { useOnFlightClock } from "@/hooks/useFlightClock";
import type { FlightClock } from "@/lib/flyover/clock";
import type { FlightPlace } from "@/lib/flyover/figures";
import { LINE } from "@/lib/flyover/light";
import type { Stretch } from "@/lib/flyover/moments";
import { heightAt, SHAPE_STEPS, type RunShape } from "@/lib/flyover/shape";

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

/** Pixels tall, with room at the top and the foot for the line's own width. */
const HEIGHT = 44;
const TOP = 4;
const FOOT = 42;
const yOf = (height: number) => FOOT - (FOOT - TOP) * height;

const LABELS = { elevation: "Elevation", pace: "Pace", rail: null };

/** A part of the run, from one share of it to another, as SVG paths: its
 *  outline, and what is under it. */
function pathsOf(shape: RunShape, from: number, to: number) {
  const steps = [from * SHAPE_STEPS];
  for (let x = Math.floor(steps[0]) + 1; x < to * SHAPE_STEPS; x++)
    steps.push(x);
  steps.push(to * SHAPE_STEPS);
  const line = `M${steps
    .map(
      (x) =>
        `${x.toFixed(2)},${yOf(heightAt(shape, x / SHAPE_STEPS)).toFixed(1)}`
    )
    .join("L")}`;
  return {
    line,
    area: `${line}L${steps.at(-1)!.toFixed(2)},${HEIGHT}L${steps[0].toFixed(2)},${HEIGHT}Z`,
  };
}

interface Part {
  from: number;
  to: number;
  color: string;
  /** How strongly the outline and the area under it are painted. */
  line: number;
  area: number;
}

function Outline({ shape, parts }: { shape: RunShape; parts: Part[] }) {
  const rail = shape.kind === "rail";
  return (
    <svg
      viewBox={`0 0 ${SHAPE_STEPS} ${HEIGHT}`}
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
    move(knob.current, `translateY(${yOf(heightAt(shape, share))}px)`);
  });
  const [ahead, flown] = useMemo(() => {
    // Gold thinned over the dark is brown: it takes more of it than coral.
    const part = (from: number, to: number, color: string): Part => ({
      from,
      to,
      color,
      line: 1,
      area: color === LINE.best ? 0.6 : 0.38,
    });
    const fast = best && {
      from: best.fromM / totalDistM,
      to: Math.min(1, best.toM / totalDistM),
    };
    return [
      [
        {
          from: 0,
          to: 1,
          color: "hsl(var(--stage-foreground))",
          line: 0.4,
          area: 0.16,
        },
      ],
      fast
        ? [
            part(0, fast.from, LINE.trail),
            part(fast.from, fast.to, LINE.best),
            part(fast.to, 1, LINE.trail),
          ].filter(({ from, to }) => to > from)
        : [part(0, 1, LINE.trail)],
    ];
  }, [best, totalDistM]);
  const label = LABELS[shape.kind];
  return (
    <div className="w-full">
      <p
        aria-hidden="true"
        className="min-h-[16px] text-xs/[1.33] font-medium text-stage-muted [@container_flight_(max-height:26.5rem)]:hidden"
      >
        {label}
      </p>
      <div {...grip} className={grip?.className} style={{ height: HEIGHT }}>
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
