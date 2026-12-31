import { useReducedMotion } from "@/hooks/useReducedMotion";
import { EASE_MOVE_CSS } from "@/lib/motion";
import type { SessionSegment } from "@/lib/runSegments";

/** A stripe group per effort or recovery. The same steps are drawn before
 * and during the run. Only the pointer's position changes on a handoff. */
export default function IntervalRhythm({
  segments,
  current,
}: {
  segments: readonly SessionSegment[];
  current?: number;
}) {
  const reduce = useReducedMotion();
  const phases = segments.flatMap(({ type }, i) =>
    type === "recovery" || type === "moderate" || type === "hard"
      ? [{ index: i, easy: type === "recovery" }]
      : []
  );
  if (phases.length < 2) return null;
  const active = phases.findIndex((p) => p.index === current);
  const stride = 320 / phases.length;
  const marks = Math.max(1, Math.min(6, Math.floor(stride / 4)));
  const width = stride / (marks + 1);
  return (
    <svg
      aria-hidden="true"
      className="block w-full"
      viewBox={current === undefined ? "0 0 330 43" : "0 0 330 54"}
    >
      {phases.map(({ easy, index }, i) => (
        <g
          key={index}
          className={easy ? "text-teal" : "text-running-strong"}
          opacity={
            current === undefined || index === current
              ? 1
              : index < current
                ? 0.5
                : 0.2
          }
          transform={`translate(${i * stride + width}, 41) skewX(-10)`}
        >
          {Array.from({ length: marks }, (_, j) => (
            <rect
              key={j}
              x={j * width}
              y={easy ? -15 : -40}
              width={width * 0.76}
              height={easy ? 15 : 40}
              rx={Math.min(width / 3, 1.5)}
              opacity={0.45 + (0.55 * (j + 1)) / marks}
              fill="currentColor"
            />
          ))}
        </g>
      ))}
      {active >= 0 && (
        <path
          fill="currentColor"
          d="M-5 53L0 47L5 53Z"
          style={{
            transform: `translateX(${(active + 0.5) * stride + 3}px)`,
            transition: reduce ? "none" : `transform 375ms ${EASE_MOVE_CSS}`,
          }}
        />
      )}
    </svg>
  );
}
