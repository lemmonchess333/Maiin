import { dataColour } from "@/lib/theme";

interface Shape {
  viewBox: string;
  /** The route, a made-up loop drawn as a run's map is. */
  route: string;
  /** How much of it is run, out of 100 (`pathLength`): where `you` stands. */
  run: number;
  ghost: readonly [number, number];
  you: readonly [number, number];
  line: number;
  dot: number;
  /** What the dots stand on, so each is cut clear of the line. */
  ground: string;
}

/** Across the width of the offer's card. */
const WIDE: Shape = {
  viewBox: "0 0 180 96",
  route:
    "M14 74 C10 48 22 20 50 18 S92 34 110 24 S146 6 164 26 S174 66 150 72 S108 56 88 68 S30 92 14 74",
  run: 49,
  ghost: [109.5, 24.3],
  you: [163.8, 25.8],
  line: 4,
  dot: 8,
  ground: "hsl(var(--card))",
};

/** In a row's small square, where the wide loop was a squiggle. */
const SQUARE: Shape = {
  viewBox: "2 0 48 48",
  route: "M10 36 C6 20 12 6 26 8 S38 12 42 22 S40 42 28 38 S14 46 10 36",
  run: 56,
  ghost: [25, 7.9],
  you: [42, 21.9],
  line: 3,
  dot: 4.5,
  ground: "hsl(var(--muted))",
};

/**
 * The runner ahead of their ghost on a route, for the offer's picture of
 * racing a past run (`ProJobPicture`, `ProJobLead`): the part run in the
 * running coral, the rest in grey, and the ghost a paler dot, as on the live
 * map. A drawing beside words that say the same, so hidden from a screen
 * reader.
 */
export default function GhostRoute({
  square = false,
  className,
}: {
  square?: boolean;
  className?: string;
}) {
  const { viewBox, route, run, ghost, you, line, dot, ground } = square
    ? SQUARE
    : WIDE;
  const coral = dataColour("running");
  return (
    <svg
      viewBox={viewBox}
      width="100%"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <g fill="none" strokeWidth={line} strokeLinecap="round">
        <path d={route} stroke="hsl(var(--muted-foreground) / 0.3)" />
        <path
          d={route}
          pathLength={100}
          stroke={coral}
          strokeDasharray={`${run} 100`}
        />
      </g>
      <circle cx={ghost[0]} cy={ghost[1]} r={dot} fill={ground} />
      <circle
        cx={ghost[0]}
        cy={ghost[1]}
        r={dot}
        fill={coral}
        fillOpacity={0.45}
      />
      <circle
        cx={you[0]}
        cy={you[1]}
        r={dot * 1.12}
        fill={coral}
        stroke={ground}
        strokeWidth={line * 0.7}
      />
    </svg>
  );
}
