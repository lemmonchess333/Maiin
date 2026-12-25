// The display register's wide italic cut, as FinishHero loads it.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Check } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { haptic } from "@/lib/haptic";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { cn } from "@/lib/utils";
import { formatRestChipLabel } from "@/lib/exerciseRestOverrides";
import { holdCue } from "@/features/program/liftCues";

interface IsometricHoldTimerProps {
  /** Target hold duration in seconds for the current set. */
  targetSeconds: number;
  /** Called when the lifter applies the timed hold to the active set row. */
  onApplySeconds: (seconds: number) => void;
  /** The coach, when they are on: halfway, the last five seconds, the end.
   *  Nobody holding a plank can see the screen. */
  onSay?: (cue: string) => void;
}

/** Same 240-unit SVG ring geometry as RestRing. */
const R = 108;
const RING = 2 * Math.PI * R;

/**
 * Live stopwatch for timed isometric holds (`repUnit === "seconds"`), anchored
 * on wall-clock time so screen-locking never drifts the hold.
 *
 * Mid-session screen craft (DESIGN_GUIDE §14x): draws at arm's-length display
 * scale inside a radial ring (`stroke-lifting` while holding -> `stroke-success`
 * when the target is reached, matching `RestRing`), ticks through the final
 * 3-2-1 seconds before playing `restOver` on completion, and keeps its controls
 * secondary so the workout's bottom `Log set` remains the screen's one filled
 * button.
 */
export default function IsometricHoldTimer({
  targetSeconds,
  onApplySeconds,
  onSay,
}: IsometricHoldTimerProps) {
  const reducedMotion = useReducedMotion();
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  /* The row's figure is the target until the hold starts. "Use" writes the
     seconds held to that row, so from then on the target is kept: a 24 s
     hold of 30 read "Target reached". */
  const [target, setTarget] = useState(targetSeconds);
  if (!running && elapsedMs === 0 && target !== targetSeconds)
    setTarget(targetSeconds);
  const safeTarget = Math.max(5, Math.round(target || 30));
  const startedAtRef = useRef<number | null>(null);
  const baseMsRef = useRef(0);
  const targetHitRef = useRef(false);
  /** The row holds this hold's seconds, for Reset to take back. */
  const appliedRef = useRef(false);
  const lastCountdownSecRef = useRef<number | null>(null);
  const lastSaidSecRef = useRef<number | null>(null);
  const say = useEffectEvent((cue: string) => onSay?.(cue));

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      if (startedAtRef.current === null) return;
      const nextMs = baseMsRef.current + (Date.now() - startedAtRef.current);
      setElapsedMs(nextMs);
      const remainingSec = safeTarget - Math.floor(nextMs / 1000);
      if (remainingSec >= 0 && lastSaidSecRef.current !== remainingSec) {
        lastSaidSecRef.current = remainingSec;
        const cue = holdCue(remainingSec, safeTarget);
        if (cue) say(cue);
      }
      if (
        remainingSec >= 1 &&
        remainingSec <= 3 &&
        lastCountdownSecRef.current !== remainingSec
      ) {
        lastCountdownSecRef.current = remainingSec;
        haptic("tick");
      }
      if (!targetHitRef.current && nextMs >= safeTarget * 1000) {
        targetHitRef.current = true;
        haptic("restOver");
      }
    };
    tick();
    const id = window.setInterval(tick, 200);
    return () => window.clearInterval(id);
  }, [running, safeTarget]);

  const elapsedSec = Math.floor(elapsedMs / 1000);
  const progress = Math.min(1, elapsedMs / (safeTarget * 1000));
  const reachedTarget = elapsedSec >= safeTarget;

  const toggle = () => {
    haptic("light");
    if (running) {
      if (startedAtRef.current !== null) {
        baseMsRef.current += Date.now() - startedAtRef.current;
        setElapsedMs(baseMsRef.current);
      }
      startedAtRef.current = null;
      setRunning(false);
    } else {
      startedAtRef.current = Date.now();
      setRunning(true);
    }
  };

  const reset = () => {
    haptic("light");
    startedAtRef.current = null;
    baseMsRef.current = 0;
    targetHitRef.current = false;
    lastCountdownSecRef.current = null;
    lastSaidSecRef.current = null;
    setRunning(false);
    setElapsedMs(0);
    if (appliedRef.current) onApplySeconds(safeTarget);
    appliedRef.current = false;
  };

  const apply = () => {
    const finalSec = Math.max(1, elapsedSec);
    if (running) {
      startedAtRef.current = null;
      baseMsRef.current = finalSec * 1000;
      setRunning(false);
    }
    haptic("light");
    appliedRef.current = true;
    onApplySeconds(finalSec);
  };

  return (
    <Card
      as="section"
      aria-label="Hold timer"
      size="compact"
      tone="flat"
      className="flex flex-col items-center gap-3 py-4"
    >
      <div className="@container relative size-[184px] shrink-0">
        <svg
          viewBox="0 0 240 240"
          className="size-full -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="120"
            cy="120"
            r={R}
            fill="none"
            strokeWidth="10"
            stroke="hsl(var(--muted-foreground) / 0.22)"
          />
          <circle
            cx="120"
            cy="120"
            r={R}
            fill="none"
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={RING}
            strokeDashoffset={reachedTarget ? 0 : RING * (1 - progress)}
            className={cn(
              !reducedMotion &&
                "transition-[stroke-dashoffset] duration-200 ease-out",
              "stroke-lifting"
            )}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
          <span
            className={cn(
              "text-small",
              reachedTarget
                ? "font-semibold text-foreground"
                : "text-muted-foreground"
            )}
          >
            {reachedTarget ? (
              "Target reached"
            ) : (
              <>
                Target{" "}
                <span className="font-mono tabular-nums">
                  {formatRestChipLabel(safeTarget)}
                </span>
              </>
            )}
          </span>
          <p
            data-testid="hold-timer-readout"
            role="timer"
            aria-label="Hold duration"
            className="ds-display-figure ds-display-ring whitespace-nowrap text-foreground"
          >
            {formatRestChipLabel(elapsedSec)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <Button
          variant="secondary"
          size="md"
          leftIcon={
            running ? (
              <Pause className="size-4" aria-hidden="true" />
            ) : (
              <Play className="size-4" aria-hidden="true" />
            )
          }
          onClick={toggle}
        >
          {running ? "Pause" : elapsedSec > 0 ? "Resume" : "Start hold"}
        </Button>
        {elapsedSec > 0 && (
          <>
            <Button
              variant="secondary"
              size="md"
              leftIcon={<Check className="size-4" aria-hidden="true" />}
              onClick={apply}
            >
              <span>
                Use{" "}
                <span className="font-mono tabular-nums">
                  {formatRestChipLabel(elapsedSec)}
                </span>
              </span>
            </Button>
            <IconButton
              variant="ghost"
              aria-label="Reset hold timer"
              icon={<RotateCcw className="size-4" aria-hidden="true" />}
              onClick={reset}
            />
          </>
        )}
      </div>
    </Card>
  );
}
