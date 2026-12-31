import { sparklineDomain } from "@/lib/sparklineDomain";
import { parseLocalDate } from "@/lib/dateHelpers";
import { dataColour } from "@/lib/theme";

const DAY_MS = 86_400_000;

/**
 * A lift's or the score's line through time, in two parts: the last 3 months, which every
 * account's charts draw, and what stands before them, which Pro's do. The
 * free part is grey and Pro's is in colour, the lifting purple unless the
 * line is not a lift's, so the picture is the offer. Points sit at their dates, not evenly, or a month off would vanish.
 * Decoration beside words that say the same, so hidden from a screen reader.
 */
export default function HistoryLine({
  points,
  freeFrom,
  width,
  height,
  color = dataColour("lifting"),
  className,
}: {
  points: readonly { day: string; value: number }[];
  freeFrom: string;
  width: number;
  height: number;
  color?: string;
  className?: string;
}) {
  if (points.length < 2) return null;
  const at = (day: string) => parseLocalDate(day).getTime() / DAY_MS;
  const start = at(points[0].day);
  const span = at(points[points.length - 1].day) - start || 1;
  const [lo, hi] = sparklineDomain(points.map((p) => p.value));
  const inset = 4;
  const x = (day: string) =>
    inset + ((at(day) - start) / span) * (width - inset * 2);
  const y = (value: number) =>
    inset + (1 - (value - lo) / (hi - lo)) * (height - inset * 2);
  const line = (part: typeof points) =>
    part
      .map((p) => `${x(p.day).toFixed(1)},${y(p.value).toFixed(1)}`)
      .join(" ");
  const firstFree = points.findIndex((p) => p.day >= freeFrom);
  const split = firstFree === -1 ? points.length : firstFree;
  const latest = points[points.length - 1];
  const stroke = {
    fill: "none",
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width="100%"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {split < points.length ? (
        <polyline
          points={line(points.slice(Math.max(0, split - 1)))}
          stroke="hsl(var(--muted-foreground))"
          {...stroke}
        />
      ) : null}
      <polyline
        points={line(points.slice(0, split))}
        stroke={color}
        {...stroke}
      />
      <circle
        cx={x(latest.day)}
        cy={y(latest.value)}
        r={3}
        fill="hsl(var(--muted-foreground))"
      />
    </svg>
  );
}
