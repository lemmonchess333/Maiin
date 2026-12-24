import { sparklineDomain } from "@/lib/sparklineDomain";
import { parseLocalDate } from "@/lib/dateHelpers";
import { THEME } from "@/lib/theme";

const DAY_MS = 86_400_000;

/**
 * A lift's line through time, in two parts: the last 3 months, which every
 * account's charts draw, and what stands before them, which Pro's do. The
 * free part is grey and Pro's is the lifting purple, so the picture is the
 * offer. Points sit at their dates, not evenly, or a month off would vanish.
 * Decoration beside words that say the same, so hidden from a screen reader.
 */
export default function HistoryLine({
  points,
  freeFrom,
  width,
  height,
  className,
}: {
  points: readonly { day: string; e1rm: number }[];
  freeFrom: string;
  width: number;
  height: number;
  className?: string;
}) {
  if (points.length < 2) return null;
  const at = (day: string) => parseLocalDate(day).getTime() / DAY_MS;
  const start = at(points[0].day);
  const span = at(points[points.length - 1].day) - start || 1;
  const [lo, hi] = sparklineDomain(points.map((p) => p.e1rm));
  const inset = 4;
  const x = (day: string) =>
    inset + ((at(day) - start) / span) * (width - inset * 2);
  const y = (e1rm: number) =>
    inset + (1 - (e1rm - lo) / (hi - lo)) * (height - inset * 2);
  const line = (part: typeof points) =>
    part.map((p) => `${x(p.day).toFixed(1)},${y(p.e1rm).toFixed(1)}`).join(" ");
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
        stroke={THEME.lifting}
        {...stroke}
      />
      <circle
        cx={x(latest.day)}
        cy={y(latest.e1rm)}
        r={3}
        fill="hsl(var(--muted-foreground))"
      />
    </svg>
  );
}
