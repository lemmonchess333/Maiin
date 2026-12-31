import { m } from "framer-motion";
import Button from "@/components/ui/Button";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import type { SessionPlayer } from "@/hooks/useSessionPlayer";
import { EASE_OUT } from "@/lib/motion";
import { formatClock } from "@/utils/formatters";
import IntervalRhythm from "./IntervalRhythm";
import type { SessionSegment } from "@/lib/runSegments";

const lane = "M0 39 Q160 60 320 5";

/** The x controls of this quadratic are evenly spaced. Its parametric
 * point at t is exactly (320t, 39 + 42t - 76t²), including at both ends. */
function Track({ fraction }: { fraction: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="-5 0 330 84"
      className="pointer-events-none block w-full -mt-4"
    >
      {Array.from({ length: 9 }, (_, i) => (
        <path
          key={i}
          d={lane}
          fill="none"
          stroke="currentColor"
          strokeOpacity={(9 - i) / 21}
          transform={`translate(0 ${i * 4})`}
        />
      ))}
      <path
        d={lane}
        pathLength="1"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={`${fraction} 1`}
        fill="none"
      />
      <circle
        cx={320 * fraction}
        cy={39 + 42 * fraction - 76 * fraction * fraction}
        r="4"
        className="fill-foreground stroke-background"
        strokeWidth="1.5"
      />
    </svg>
  );
}

function phaseName(s: SessionSegment) {
  if (s.type === "recovery") return s.label === "Recover" ? "Easy" : s.label;
  if (s.type === "warmup" || s.type === "cooldown") return s.label;
  if (s.label.includes("uphill")) return "Uphill";
  if (s.label.includes("downhill")) return "Downhill";
  if (s.label.includes("climb")) return "Climb";
  return "Fast";
}

/** Pure readout. No second countdown or speech queue. Skipping, pausing,
 * resuming and the coach all see the session player's committed step. */
export default function TimedInterval({
  player,
  eyebrow,
  headline,
  onSkip,
  paused,
}: {
  player: SessionPlayer;
  eyebrow: string;
  headline: string;
  onSkip: () => void;
  paused: boolean;
}) {
  const reduce = useReducedMotion();
  const { current, next, state, segments } = player;
  if (!current || current.target.kind !== "duration") return null;
  const seconds = current.target.seconds;
  const left = Math.max(0, Math.ceil(seconds - state.phaseElapsed));
  const cool =
    current.type === "recovery" ||
    current.type === "warmup" ||
    current.type === "cooldown";
  const label = phaseName(current);
  // Schedule only the fade, from the player's remaining time. Holding
  // the clock cancels it and restores the current instruction.
  const fading = !reduce && !paused && left === 1 && !!next;
  return (
    // The run's sheet is dark in both themes, so this is too.
    <div
      className="dark on-photo on-stage text-center text-foreground"
      data-timed-interval=""
    >
      <div aria-live="polite" aria-atomic="true">
        <p
          className="text-sm font-semibold text-muted-foreground"
          data-step-eyebrow=""
        >
          {eyebrow}
        </p>
        <m.p
          key={state.index}
          className={`text-hero font-extrabold ${cool ? "text-teal" : "text-running-strong"}`}
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: fading ? 0.25 : 1 }}
          transition={{
            duration: reduce ? 0 : fading ? 0.14 : 0.16,
            delay: fading
              ? Math.max(0, seconds - state.phaseElapsed - 0.14)
              : 0,
            ease: EASE_OUT,
          }}
        >
          {label}
        </m.p>
      </div>
      <p
        className="font-figure tabular-nums font-bold leading-none text-[length:clamp(52px,min(29vw,15dvh),138px)]"
        role="timer"
      >
        {formatClock(left)}
      </p>
      <div className={cool ? "text-teal" : "text-running-strong"}>
        <Track
          fraction={Math.min(
            1,
            Math.max(0, state.phaseElapsed / Math.max(1, seconds))
          )}
        />
      </div>
      <IntervalRhythm segments={segments} current={state.index} />
      <div className="mt-1 flex items-center justify-between text-left gap-2">
        <div className="text-sm text-muted-foreground">
          {current.paceTarget && <p>{headline}</p>}
          {next ? (
            <p>
              Next{" "}
              <span className="font-semibold text-foreground">
                {phaseName(next)}
                {next.rep && next.type !== "recovery" ? ` ${next.rep}` : ""}
              </span>
              {next.target.kind === "duration" &&
                ` · ${formatClock(next.target.seconds)}`}
            </p>
          ) : (
            <p>Last step. Bring it home.</p>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          className="shrink-0 text-sm text-muted-foreground"
          disabled={paused}
          aria-label="Skip to the next step"
          onClick={onSkip}
        >
          Skip step
        </Button>
      </div>
    </div>
  );
}
