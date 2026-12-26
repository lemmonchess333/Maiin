import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  abbreviateK,
  formatDayMonth,
  formatDayMonthYear,
} from "@/utils/formatters";
import { parseLocalDate } from "@/lib/dateHelpers";
import { useChartEntrance } from "@/hooks/useChartEntrance";
import { haptic } from "@/lib/haptic";
import { monotonePath, niceAxis } from "@/lib/lineDrawing";
import { cn } from "@/lib/utils";

export interface ExerciseProgressPoint {
  /** The session's own id: two on one day are two points. */
  id: string;
  date: string;
  value: number;
  // Whether this session holds the all-time best for the active metric:
  // the one gold point on the line.
  isPR: boolean;
}

interface Props {
  data: ExerciseProgressPoint[];
  accent: string;
  metricLabel: string;
  unit: string;
  /** The session the page is showing, by its place in `data`. */
  chosen: number;
  onChoose: (index: number) => void;
}

const HEIGHT = 212;
/** With one session there is no scale and no dates to read under it. */
const ONE_HEIGHT = 128;
/** The plot's own edges: the axis figures at its left, clear of a ringed
 *  dot on the first session, and the dates under it. */
const LEFT = 40;
const RIGHT = 14;
const TOP = 14;
const BOTTOM = 176;
/** Before it is measured, and where nothing measures (tests). */
const WIDTH = 361;
/** Past this many sessions the dots run into one another: the line alone,
 *  with the best and the chosen one on it. */
const DOTS_MAX = 45;
/** A finger has to move this far along the line before it is choosing: a
 *  scroll that starts on the chart is not. */
const SLIDE_START_PX = 5;
const HAPTIC_COOLDOWN_MS = 60;

function formatValue(value: number, unit: string, spoken = false) {
  const number = value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (unit === "s") {
    return spoken ? `${number} second${value === 1 ? "" : "s"}` : `${number} s`;
  }
  return `${number} ${unit === "reps" && value === 1 ? "rep" : unit}`;
}

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));

/**
 * One lift, session by session, and the one the page is showing.
 *
 * A tap or a finger along the line chooses a session and it stays chosen
 * when the finger lifts (owner, 26 December 2026, §14bb): the page's figure,
 * the sentence under it and the row under the chart all follow it, so
 * nothing pops up beside the finger. A dashed line, a ringed dot with a
 * soft light behind it, and its date in a pill on the axis say which it is.
 * The gold best stays gold while another is chosen.
 *
 * Drawn here rather than by Recharts: the chosen point has to know where
 * the line is.
 */
export default function ExerciseProgressChart({
  data,
  accent,
  metricLabel,
  unit,
  chosen,
  onChoose,
}: Props) {
  const ids = useId().replace(/:/g, "");
  /* The line draws from the first session to the last, then its dots
     land, once a visit; a metric or a range chosen afterwards redraws it
     where it stands. */
  const entrance = useChartEntrance<HTMLDivElement>("exercise-progress", {
    ready: data.length > 0,
  });
  const [width, setWidth] = useState(WIDTH);
  useLayoutEffect(() => {
    const el = entrance.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setWidth(el.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [entrance]);

  /** Where the finger is, while it is on the line. */
  const [finger, setFinger] = useState<number | null>(null);
  const touch = useRef<{ id: number; x: number; sliding: boolean } | null>(
    null
  );
  const lastIndex = useRef<number | null>(null);
  const lastHapticAt = useRef(0);

  const last = data.length - 1;
  const can = last > 0;
  const plot = width - LEFT - RIGHT;
  const { axis, line, points } = useMemo(() => {
    const axis = niceAxis(data.map((d) => d.value));
    const points = data.map(
      (d, i) =>
        [
          LEFT + (last > 0 ? (plot * i) / last : 0),
          BOTTOM -
            ((d.value - axis.lo) * (BOTTOM - TOP)) / (axis.hi - axis.lo || 1),
        ] as const
    );
    return { axis, points, line: monotonePath(points) };
  }, [data, last, plot]);

  if (data.length === 0) {
    return (
      <div className="flex h-[212px] items-center justify-center">
        <p className="text-sm text-muted-foreground">
          No sessions in this range
        </p>
      </div>
    );
  }

  // Screen-reader summary: session count, range, latest value, and the best
  // — enough to convey the trend without the visual.
  const sentence = () => {
    const day = (key: string) => formatDayMonth(parseLocalDate(key));
    const best = data.find((d) => d.isPR);
    return `Progression chart, ${metricLabel}. ${data.length} session${data.length === 1 ? "" : "s"} from ${day(data[0].date)} to ${day(data[last].date)}. Latest value: ${formatValue(data[last].value, unit, true)}.${best ? ` Best: ${formatValue(best.value, unit, true)}, on ${day(best.date)}.` : ""}`;
  };

  if (!can)
    return (
      /* Where the line will go. No gold: a first session is a best only
         because there is nothing to beat. */
      <div ref={entrance} role="img" aria-label={sentence()}>
        <svg
          width={width}
          height={ONE_HEIGHT}
          viewBox={`0 0 ${width} ${ONE_HEIGHT}`}
          className="block"
          fill="none"
          aria-hidden="true"
        >
          {[0.16, 0.5, 0.84].map((at) => (
            <path
              key={at}
              d={`M0 ${ONE_HEIGHT * at}H${width}`}
              className="stroke-border"
              strokeDasharray="2 5"
            />
          ))}
          <path
            data-chart-line=""
            d={`M${LEFT} ${ONE_HEIGHT / 2}H${width - RIGHT}`}
            style={{ stroke: accent }}
            strokeWidth={3}
            strokeDasharray="1 11"
            strokeLinecap="round"
            opacity={0.45}
          />
          <circle
            data-chosen-point={data[0].id}
            cx={LEFT}
            cy={ONE_HEIGHT / 2}
            r={9}
            className="stroke-foreground"
            style={{ fill: accent }}
            strokeWidth={3}
          />
        </svg>
      </div>
    );

  const on = clamp(chosen, 0, last);
  const [x, y] = points[on];
  const bestAt = data.findIndex((d) => d.isPR);
  const day = (key: string) => parseLocalDate(key);
  const years = new Set(data.map((d) => d.date.slice(0, 4)));
  /* The year only when the line runs across one. */
  const dayText = (key: string) =>
    years.size > 1 ? formatDayMonthYear(day(key)) : formatDayMonth(day(key));

  const best = data[bestAt];

  const choose = (clientX: number, box: DOMRect) => {
    const across = clamp(clientX - box.left, LEFT, box.width - RIGHT);
    const share = (across - LEFT) / Math.max(1, box.width - LEFT - RIGHT);
    const index = Math.round(share * last);
    setFinger(across);
    if (index === lastIndex.current) return;
    lastIndex.current = index;
    const now = Date.now();
    if (now - lastHapticAt.current >= HAPTIC_COOLDOWN_MS) {
      lastHapticAt.current = now;
      haptic("select");
    }
    onChoose(index);
  };
  const letGo = () => {
    touch.current = null;
    lastIndex.current = null;
    setFinger(null);
  };
  const pointer = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (!e.isPrimary || e.button > 0) return;
      touch.current = { id: e.pointerId, x: e.clientX, sliding: false };
      lastIndex.current = on;
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const t = touch.current;
      if (!t || t.id !== e.pointerId) return;
      if (!t.sliding) {
        if (Math.abs(e.clientX - t.x) < SLIDE_START_PX) return;
        t.sliding = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      choose(e.clientX, e.currentTarget.getBoundingClientRect());
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      const t = touch.current;
      if (!t || t.id !== e.pointerId) return;
      // A tap chooses the session nearest to it.
      if (!t.sliding)
        choose(e.clientX, e.currentTarget.getBoundingClientRect());
      letGo();
    },
    // A scroll took the touch over: what was chosen stands.
    onPointerCancel: letGo,
  };

  /* The date's pill, held inside the plot's edges. The words are 13px, so
     about 7px a letter. */
  const picked = dayText(data[on].date);
  const pillWidth = Math.max(62, Math.round(picked.length * 7.2 + 22));
  const lineX = finger ?? x;
  const pillX = clamp(lineX, pillWidth / 2, width - pillWidth / 2);
  const settle =
    finger === null &&
    "motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out";
  const glide =
    "motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out";

  return (
    <div className="relative rounded-xl has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-primary">
      <div
        ref={entrance}
        data-testid="exercise-progress-scrub-surface"
        data-no-page-swipe=""
        className="relative h-[212px] cursor-pointer touch-pan-y select-none"
        role="img"
        aria-label={sentence()}
        {...pointer}
      >
        <svg
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          className="block overflow-visible"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={`${ids}-fill`} x1="0" x2="0" y1="0" y2="1">
              <stop style={{ stopColor: accent, stopOpacity: 0.34 }} />
              <stop offset="1" style={{ stopColor: accent, stopOpacity: 0 }} />
            </linearGradient>
            <radialGradient id={`${ids}-light`}>
              <stop
                offset=".25"
                style={{ stopColor: accent, stopOpacity: 0.5 }}
              />
              <stop offset="1" style={{ stopColor: accent, stopOpacity: 0 }} />
            </radialGradient>
          </defs>

          {axis.ticks.map((tick) => {
            const at =
              BOTTOM -
              ((tick - axis.lo) * (BOTTOM - TOP)) / (axis.hi - axis.lo || 1);
            return (
              <g key={tick}>
                <path
                  d={`M${LEFT} ${at}H${width}`}
                  className="stroke-border"
                  strokeDasharray="2 5"
                />
                <text
                  x={LEFT - 14}
                  y={at + 4}
                  textAnchor="end"
                  fontSize="12"
                  className="fill-muted-foreground font-figure tabular-nums"
                >
                  {tick >= 1000 ? abbreviateK(tick) : String(tick)}
                </text>
              </g>
            );
          })}

          <path
            data-chart-area=""
            d={`${line}L${points[last][0]} ${BOTTOM + 6}L${points[0][0]} ${BOTTOM + 6}Z`}
            fill={`url(#${ids}-fill)`}
          />
          <path
            data-chart-line=""
            d={line}
            style={{ stroke: accent }}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <g data-chart-dots="">
            {data.length <= DOTS_MAX &&
              points.map(([cx, cy], i) =>
                i === bestAt ? null : (
                  <circle
                    key={data[i].id}
                    cx={cx}
                    cy={cy}
                    r={3.2}
                    style={{ fill: accent }}
                  />
                )
              )}
          </g>

          <g data-chart-fade="">
            {
              <path
                d={`M0 ${TOP - 8}V${BOTTOM + 10}`}
                className={cn("stroke-foreground", settle)}
                style={{ transform: `translateX(${lineX}px)` }}
                strokeWidth={1.5}
                strokeDasharray="3 4"
                opacity={0.7}
              />
            }
            <circle
              r={26}
              fill={`url(#${ids}-light)`}
              className={cn(glide)}
              style={{ transform: `translate(${x}px, ${y}px)` }}
            />
            {/* Gold means a best across Tropos (DS3). The ring is the page's
                own colour, which lifts the point off its line. */}
            {best && (
              <circle
                data-best-point=""
                cx={points[bestAt][0]}
                cy={points[bestAt][1]}
                r={6}
                className="fill-achievement stroke-background"
                strokeWidth={2}
              />
            )}
            <circle
              data-chosen-point={data[on].id}
              r={9}
              className={cn(
                "stroke-foreground",
                on === bestAt && "fill-achievement",
                glide
              )}
              style={{
                transform: `translate(${x}px, ${y}px)`,
                ...(on !== bestAt && { fill: accent }),
              }}
              strokeWidth={3}
            />
          </g>

          {/* The first and last dates stand; the chosen one is a pill, and
              an end it covers steps aside. */}
          {[0, last].map((i) => (
            <text
              key={i}
              x={i === 0 ? LEFT - 6 : width - 2}
              y={205}
              textAnchor={i === 0 ? "start" : "end"}
              fontSize="13"
              className="fill-muted-foreground motion-safe:transition-opacity"
              opacity={
                Math.abs(pillX - points[i][0]) < pillWidth / 2 + 46 ? 0 : 1
              }
            >
              {dayText(data[i].date)}
            </text>
          ))}
          <g
            className={cn(settle)}
            style={{ transform: `translateX(${pillX}px)` }}
            data-testid="chosen-date"
          >
            <rect
              x={-pillWidth / 2}
              y={187}
              width={pillWidth}
              height={25}
              rx={12.5}
              className="fill-foreground"
            />
            <text
              y={204}
              textAnchor="middle"
              fontSize="13"
              fontWeight="700"
              className="fill-background"
            >
              {picked}
            </text>
          </g>
        </svg>
      </div>
      {/* The same choice for a screen reader and a keyboard: a slider with a
          stop a session. */}
      {
        <input
          type="range"
          className="sr-only"
          aria-label="Session"
          min={0}
          max={last}
          step={1}
          value={on}
          aria-valuetext={`${formatDayMonth(day(data[on].date))}, ${formatValue(data[on].value, unit, true)}${on === bestAt ? ", best" : ""}`}
          onChange={(e) => {
            haptic("select");
            onChoose(Number(e.target.value));
          }}
        />
      }
    </div>
  );
}
