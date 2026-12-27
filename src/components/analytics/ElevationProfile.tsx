import { useMemo, useRef, useState, type PointerEvent } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";
import type { GPSPoint } from "../../lib/gps";
import SectionHeading from "@/components/ui/SectionHeading";
import { CHART_GRID_PROPS } from "./chartStyles";
import ChartAreaGradient from "./ChartAreaGradient";
import { distanceValue, elevationLabel } from "@/lib/runLabels";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useChartEntrance } from "@/hooks/useChartEntrance";
import { haptic } from "@/lib/haptic";
import { formatSigned } from "@/utils/formatters";

interface ElevationProfileProps {
  points: GPSPoint[];
  accentColor?: string;
  /** Fired as the runner drags/hovers across the elevation curve (and `null`
   *  on release) so a parent like `RunDetail` can sync a live marker onto the
   *  route map. */
  onScrubPoint?: (point: GPSPoint | null) => void;
}

interface ElevationSample {
  i: number;
  alt: number;
  distM: number;
  gradePct: number | null;
  point: GPSPoint;
}

const HAPTIC_COOLDOWN_MS = 60;
const DEG_TO_RAD = Math.PI / 180;

function segmentMeters(a: GPSPoint, b: GPSPoint): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * DEG_TO_RAD) *
      Math.cos(b.lat * DEG_TO_RAD) *
      Math.sin(dLon / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

export default function ElevationProfile({
  points,
  accentColor = "hsl(var(--running))",
  onScrubPoint,
}: ElevationProfileProps) {
  const unit = useDistanceUnit();
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const lastHapticAtRef = useRef(0);
  const lastIndexRef = useRef<number | null>(null);

  // Filter FIRST, then derive the decimation stride from the filtered
  // length — the old stride came off the unfiltered array while the
  // modulo ran over the filtered one, skewing the sample. Min/max (the
  // header label and the y-domain) come from ALL altitude points, not
  // the ~200-point render sample, so a short spike that lands between
  // samples can't shrink the stated range. Loop rather than
  // Math.min(...spread): long runs carry thousands of GPS points and a
  // spread that size can overflow the argument stack.
  const { data, minAlt, maxAlt } = useMemo(() => {
    const withAlt: Array<{ point: GPSPoint; alt: number; distM: number }> = [];
    let cumM = 0;
    let lo = Infinity;
    let hi = -Infinity;

    for (let idx = 0; idx < points.length; idx++) {
      const p = points[idx];
      if (idx > 0 && !p.breakBefore) {
        cumM += segmentMeters(points[idx - 1], p);
      }
      if (p.altitude == null) continue;
      const alt = Math.round(p.altitude);
      if (alt < lo) lo = alt;
      if (alt > hi) hi = alt;
      withAlt.push({ point: p, alt, distM: cumM });
    }

    const stride = Math.max(1, Math.ceil(withAlt.length / 200));
    const sampled: Array<{ point: GPSPoint; alt: number; distM: number }> = [];
    for (let k = 0; k < withAlt.length; k += stride) {
      sampled.push(withAlt[k]);
    }
    if (
      withAlt.length > 0 &&
      sampled[sampled.length - 1] !== withAlt[withAlt.length - 1]
    ) {
      sampled.push(withAlt[withAlt.length - 1]);
    }

    const samples: ElevationSample[] = sampled.map((s, i) => {
      const a = sampled[Math.max(0, i - 2)];
      const b = sampled[Math.min(sampled.length - 1, i + 2)];
      const dDist = b.distM - a.distM;
      const rawGrade = dDist >= 15 ? ((b.alt - a.alt) / dDist) * 100 : null;
      const gradePct =
        rawGrade != null && Number.isFinite(rawGrade)
          ? Math.max(-40, Math.min(40, Math.round(rawGrade * 10) / 10))
          : null;
      return {
        i,
        alt: s.alt,
        distM: s.distM,
        gradePct,
        point: s.point,
      };
    });

    return { data: samples, minAlt: lo, maxAlt: hi };
  }, [points]);

  /* The profile draws from the start of the run to its end, once a visit,
     its fill coming up under it. Recharts' own entrance stays off
     (`isAnimationActive={false}`): it is a requestAnimationFrame loop. */
  const entrance = useChartEntrance<HTMLDivElement>("elevation", {
    ready: data.length >= 3,
  });

  if (data.length < 3) return null;

  const active =
    scrubIndex != null && scrubIndex >= 0 && scrubIndex < data.length
      ? data[scrubIndex]
      : null;

  const updateFromClientX = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const fraction = Math.max(
      0,
      Math.min(1, (e.clientX - rect.left) / rect.width)
    );
    const nextIdx = Math.round(fraction * (data.length - 1));
    if (nextIdx === lastIndexRef.current) return;
    lastIndexRef.current = nextIdx;
    const now = Date.now();
    if (now - lastHapticAtRef.current >= HAPTIC_COOLDOWN_MS) {
      lastHapticAtRef.current = now;
      haptic("select");
    }
    setScrubIndex(nextIdx);
    onScrubPoint?.(data[nextIdx].point);
  };

  const clearScrub = () => {
    draggingRef.current = false;
    if (lastIndexRef.current === null && scrubIndex === null) return;
    lastIndexRef.current = null;
    setScrubIndex(null);
    onScrubPoint?.(null);
  };

  const domainSpan = Math.max(1, maxAlt - minAlt + 10);
  const scrubXPct =
    active && data.length > 1 ? (active.i / (data.length - 1)) * 100 : 0;
  const yPct = (alt: number) => ((maxAlt + 5 - alt) / domainSpan) * 100;
  const scrubYPct = active ? Math.max(4, Math.min(96, yPct(active.alt))) : 50;
  const flat = minAlt === maxAlt;

  return (
    <div className="p-4 rounded-2xl bg-card surface-flat">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
        <SectionHeading as="h3" size="compact">
          Elevation
        </SectionHeading>
        {active && (
          <p
            data-testid="elevation-scrub-readout"
            className="text-xs font-semibold font-mono tabular-nums text-foreground"
          >
            {distanceValue(active.distM, unit)} {distanceUnitLabel(unit)} ·{" "}
            {elevationLabel(active.alt, unit)}
            {active.gradePct != null
              ? ` · ${formatSigned(active.gradePct, 1)}%`
              : ""}
          </p>
        )}
      </div>

      <div className="flex">
        {/* The two heights the lines stand at, and under the chart where it
          starts and ends. It drew three dashed lines and named none of
          them. */}
        <div
          className="relative h-[100px] shrink-0 pr-2 font-mono text-caption leading-none text-muted-foreground"
          data-testid="elevation-scale"
        >
          {/* Holds the column's width: the names stand out of the flow. */}
          <span className="invisible">{elevationLabel(maxAlt, unit)}</span>
          {(flat ? [maxAlt] : [maxAlt, minAlt]).map((alt) => (
            <span
              key={alt}
              className="absolute left-0 -translate-y-1/2 whitespace-nowrap"
              style={{ top: `${yPct(alt)}%` }}
            >
              {elevationLabel(alt, unit)}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div
            ref={entrance}
            data-testid="elevation-scrub-surface"
            data-no-page-swipe=""
            className="relative touch-pan-y select-none cursor-ew-resize"
            onPointerDown={(e) => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture?.(e.pointerId);
              updateFromClientX(e);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current && e.pointerType !== "mouse") return;
              updateFromClientX(e);
            }}
            onPointerUp={clearScrub}
            onPointerCancel={clearScrub}
            onPointerLeave={() => {
              if (!draggingRef.current) clearScrub();
            }}
          >
            <ResponsiveContainer width="100%" height={100}>
              <AreaChart
                data={data}
                margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
                aria-label="Elevation profile over the run"
              >
                <ChartAreaGradient
                  id="elevGrad"
                  color={accentColor}
                  topOpacity={0.4}
                  bottomOpacity={0.02}
                />
                <CartesianGrid {...CHART_GRID_PROPS} />
                <YAxis
                  hide
                  domain={[minAlt - 5, maxAlt + 5]}
                  ticks={flat ? [maxAlt] : [minAlt, maxAlt]}
                />
                <XAxis hide />
                <Area
                  isAnimationActive={false}
                  type="monotone"
                  dataKey="alt"
                  stroke={accentColor}
                  strokeWidth={2}
                  fill="url(#elevGrad)"
                  dot={false}
                />
              </AreaChart>
            </ResponsiveContainer>

            {/* Lightweight HTML scrubber hairline + curve dot — moves smoothly on
            pointer drag without re-rendering Recharts SVG paths or pulling
            ReferenceLine/ReferenceDot into the run summary chunk. */}
            {active && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
              >
                <span
                  className="absolute inset-y-1 w-[1.5px] -translate-x-1/2 opacity-80"
                  style={{
                    left: `${scrubXPct}%`,
                    background: accentColor,
                  }}
                />
                <span
                  className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
                  style={{
                    left: `${scrubXPct}%`,
                    top: `${scrubYPct}%`,
                    background: accentColor,
                  }}
                />
              </div>
            )}
          </div>
          <div className="mt-1.5 flex justify-between font-mono text-caption leading-none text-muted-foreground">
            <span>0</span>
            <span>
              {distanceValue(data[data.length - 1].distM, unit)}{" "}
              {distanceUnitLabel(unit)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
