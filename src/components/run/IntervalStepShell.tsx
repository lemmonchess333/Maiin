import { useEffect, useRef, useState } from "react";
import TimedInterval from "./TimedInterval";
import { Check } from "lucide-react";
import { formatClock } from "@/utils/formatters";
import type { SessionPlayer } from "@/hooks/useSessionPlayer";
import { stepEyebrow, stepHeadline } from "@/lib/runSegments";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { THEME } from "@/lib/theme";
import { Button } from "@/components/ui/Button";
import {
  distanceIn,
  distanceUnitLabel,
  shortDistanceIn,
  shortDistanceUnitLabel,
} from "@/lib/distanceUnits";

/**
 * The in-run step shell (Runna teardown #3), STRUCT-SESS-02 edition:
 * a visible state machine over the canonical `SessionSegment[]` — no
 * longer intervals-only. Tempo (warmup → blocks → cooldown) and strided
 * easy runs render through exactly the same shell.
 *
 * No box of its own: it is the top of the run's panel, as the exercises are
 * the top of a workout.
 *
 *  - segmented per-step strip (whole session at a glance, current filling)
 *  - the live segment's PRESCRIPTION as the headline, re-suffixed with the
 *    personalized BAND when the runner has one (#18's band-first rule)
 *  - big countdown / metres-left, "Up next", a step-complete flash,
 *    a manual "Skip step" override, and a terminal all-steps-done state
 *
 * Colour: the run's coral (DESIGN_GUIDE §14, the live run screen), work
 * full-strength, easier segments half voltage, recovery neutral. Pinned always-dark like GuidedRunOverlay; animation is
 * opacity/width only (WKWebView-safe); reduced motion gets settled states.
 */

const RUN = THEME.running;
const TYPE_COLOR: Record<string, string> = {
  warmup: `${RUN}73`,
  easy: `${RUN}73`,
  moderate: RUN,
  hard: RUN,
  recovery: "rgba(255,255,255,0.35)",
  cooldown: `${RUN}73`,
};
const TYPE_EYEBROW: Record<string, string> = {
  warmup: RUN,
  easy: RUN,
  moderate: RUN,
  hard: RUN,
  recovery: "rgba(255,255,255,0.6)",
  cooldown: RUN,
};

/** A countdown shows 0:01 until it reaches zero — ceil before formatting. */
function countdownLabel(remainingS: number): string {
  return formatClock(Math.ceil(remainingS));
}

/** The prescription line, shared with the Watch (`stepHeadline`). */
const headlineFor = stepHeadline;

/** The step's line as the run's other words are written: the plans, the
 *  Watch and the coach share "HARD · REP 3/5"; here it reads "Hard · Rep 3
 *  of 5". */
function eyebrowLine(eyebrow: string): string {
  return eyebrow
    .toLowerCase()
    .replace(/(^|· )([a-z])/g, (_, lead: string, c: string) =>
      lead.concat(c.toUpperCase())
    )
    .replace(/(\d+)\/(\d+)/, "$1 of $2");
}

export default function IntervalStepShell({
  player,
  timedEfforts = false,
  band,
  onSkip,
  manualDistance = false,
  paused = false,
}: {
  player: SessionPlayer;
  timedEfforts?: boolean;
  band?: [number, number];
  onSkip: () => void;
  /** Typed whole-run distance supplies no live segment odometer. */
  manualDistance?: boolean;
  paused?: boolean;
}) {
  const unit = useDistanceUnit();
  const reduce = useReducedMotion();
  const { segments, state, current, next, isComplete } = player;
  const idx = state.index;

  // Step-complete flash: when the live index moves past a step, show its
  // headline with a check for a beat. Reduced motion skips the flash.
  const prevIdxRef = useRef(idx);
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    const prev = prevIdxRef.current;
    prevIdxRef.current = idx;
    if (idx > prev && prev >= 0 && prev < segments.length && !reduce) {
      setFlash(headlineFor(segments[prev], unit, band));
      const t = setTimeout(() => setFlash(null), 2200);
      return () => clearTimeout(t);
    }
    // segments/band identities are stable per run config; idx is the
    // real trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx]);

  if (idx < 0) return null;

  if (isComplete) {
    return (
      <div className="text-center">
        <p className="inline-flex items-center gap-1.5 text-h3 font-bold text-white">
          <Check
            className="size-5 shrink-0"
            style={{ color: THEME.success }}
            aria-hidden="true"
          />
          All steps complete
        </p>
        <p className="mt-1 text-sm text-white/70">
          {manualDistance
            ? "Finish the run and enter the distance covered to save it."
            : "Cruise home at an easy effort, then finish the run to save it."}
        </p>
      </div>
    );
  }

  if (!current) return null;
  // Only timed repeat sessions take the phase clock. A distance step,
  // mixed prescription and treadmill keep their pace or belt controls.
  if (timedEfforts && !manualDistance && current.target.kind === "duration") {
    return (
      <TimedInterval
        player={player}
        paused={!!paused}
        eyebrow={eyebrowLine(stepEyebrow(current))}
        headline={headlineFor(current, unit, band)}
        onSkip={onSkip}
      />
    );
  }
  const isDistanceBased = current.target.kind === "distance";
  const targetValue =
    current.target.kind === "distance"
      ? current.target.meters
      : current.target.seconds;
  const liveProgress = isDistanceBased
    ? manualDistance
      ? 0
      : Math.min(1, state.phaseDistanceCovered / Math.max(1, targetValue))
    : Math.min(1, state.phaseElapsed / Math.max(1, targetValue));

  return (
    <div>
      {/* Segmented per-step strip — the whole session at a glance. */}
      <div className="flex gap-1.5" aria-hidden="true">
        {segments.map((s, i) => (
          <div
            key={i}
            className="h-[4px] flex-1 rounded-full overflow-hidden"
            style={{ background: "rgba(255,255,255,0.10)" }}
          >
            <div
              className={
                reduce
                  ? "h-full w-full"
                  : /* Linear, as the clock is: on the house ease-out each
                       one-second tick jumped most of its way, then stalled. */
                    "h-full w-full transition-transform duration-1000 ease-linear"
              }
              style={{
                background: TYPE_COLOR[s.type],
                /* Full width, slid into place: a width retargeted every
                   second laid out and painted every frame of the run. */
                transform: `translateX(${
                  (i < idx ? 0 : i === idx ? liveProgress - 1 : -1) * 100
                }%)`,
              }}
            />
          </div>
        ))}
      </div>

      <div className="space-y-1 pt-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          {flash ? (
            <p className="inline-flex items-center gap-1 text-sm font-semibold text-white min-w-0 truncate">
              <Check
                className="size-3.5 shrink-0"
                style={{ color: THEME.success }}
                aria-hidden="true"
              />
              {flash} done
            </p>
          ) : (
            <p
              data-step-eyebrow=""
              className="text-sm font-semibold"
              style={{ color: TYPE_EYEBROW[current.type] }}
            >
              {eyebrowLine(stepEyebrow(current))}
            </p>
          )}
          <p
            className={`${manualDistance && isDistanceBased ? "text-h3" : "text-[length:clamp(24px,7.6vw,32px)]"} font-extrabold font-figure tabular-nums text-white shrink-0 leading-none`}
          >
            {isDistanceBased
              ? (() => {
                  if (manualDistance) {
                    return (
                      <>
                        {distanceIn(targetValue, unit).toFixed(2)}{" "}
                        <span className="font-sans text-sm font-medium">
                          {`${distanceUnitLabel(unit)} target`}
                        </span>
                      </>
                    );
                  }
                  const remainingMeters = Math.max(
                    0,
                    Math.round(targetValue - state.phaseDistanceCovered)
                  );
                  const useLargeUnit =
                    unit === "mi"
                      ? remainingMeters >= 400
                      : remainingMeters >= 1000;
                  const valueText = useLargeUnit
                    ? distanceIn(remainingMeters, unit).toFixed(2)
                    : String(
                        Math.round(shortDistanceIn(remainingMeters, unit))
                      );
                  const unitText = useLargeUnit
                    ? distanceUnitLabel(unit)
                    : shortDistanceUnitLabel(unit);
                  return (
                    <>
                      {valueText}{" "}
                      {/* The unit is a word beside the figure: the text face. */}
                      <span className="font-sans text-sm font-medium">
                        {unitText}
                      </span>
                    </>
                  );
                })()
              : countdownLabel(targetValue - state.phaseElapsed)}
          </p>
        </div>

        {/* The prescription IS the headline — white for maximum contrast. */}
        <p className="text-h3 font-bold text-white">
          {headlineFor(current, unit, band)}
        </p>

        {manualDistance &&
          (() => {
            const toBelt = (secPerKm: number) => {
              const kmh = 3600 / secPerKm;
              return unit === "mi" ? kmh / 1.609344 : kmh;
            };
            const beltUnit = unit === "mi" ? "mph" : "km/h";
            if (band && band[0] > 0 && band[1] > 0) {
              const slow = toBelt(band[1]).toFixed(1);
              const fast = toBelt(band[0]).toFixed(1);
              return (
                <p className="text-sm font-mono tabular-nums text-white/75">
                  Treadmill belt · {slow === fast ? fast : `${slow}–${fast}`}{" "}
                  {beltUnit}
                </p>
              );
            }
            if (current.paceTarget && current.paceTarget > 0) {
              return (
                <p className="text-sm font-mono tabular-nums text-white/75">
                  Treadmill belt · {toBelt(current.paceTarget).toFixed(1)}{" "}
                  {beltUnit}
                </p>
              );
            }
            return null;
          })()}

        {manualDistance && isDistanceBased && (
          <div className="space-y-3 pt-2">
            <p className="text-sm text-white/70">
              Distance isn’t tracked live. Mark this step complete when you’ve
              covered its target; enter the full run distance below when
              finished.
            </p>
            <Button
              variant="secondary"
              fullWidth
              onClick={onSkip}
              disabled={paused}
              aria-label="Mark distance step complete"
              className="border border-white/20 bg-white/10 text-white hover:bg-white/15"
            >
              Complete step
            </Button>
          </div>
        )}

        {/* A one-step session (an easy 30) has no next step to name or
            skip to, and its only step is not a closing stretch: "Last
            step — bring it home." read from the first second. */}
        {segments.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-0.5">
            <p className="min-w-0 text-sm text-white/55">
              {next ? (
                <>
                  Up next:{" "}
                  <span className="text-white/70 font-medium">
                    {headlineFor(next, unit, band)}
                  </span>
                </>
              ) : (
                "Last step. Bring it home."
              )}
            </p>
            <button
              type="button"
              onClick={onSkip}
              disabled={manualDistance && paused}
              className="ml-auto shrink-0 min-h-[44px] -my-[8px] -mr-[12px] px-[12px] text-sm font-semibold text-white/80 transition-transform active:scale-[0.97]"
              aria-label="Skip to the next step"
            >
              Skip step
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
