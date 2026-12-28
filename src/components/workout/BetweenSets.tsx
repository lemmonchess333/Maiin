import { useId, useLayoutEffect, useRef, useState } from "react";
import {
  Check,
  ChevronRight,
  List,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import BrandMark from "@/components/ui/BrandMark";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptic } from "@/lib/haptic";
import { formatClock } from "@/utils/formatters";
import type { RestNextSet } from "@/lib/liftRest";
import "./restDial.css";

const marks = Array.from({ length: 90 }, (_, i) => i);
const presets = [60, 90, 120, 180];

interface ClockProps {
  remaining: number;
  target: number;
  paused: boolean;
  endsAt?: number;
}

function RestRing({ remaining, target, paused, endsAt }: ClockProps) {
  const hand = useRef<SVGGElement>(null);
  const reduced = useReducedMotion();
  const ready = remaining === 0;
  // Multiply first so 29 of 90 never rounds up to 30 illuminated strokes.
  const lit =
    target > 0 ? Math.min(90, Math.ceil((remaining * 90) / target)) : 0;
  const angle = target > 0 ? Math.min(360, (remaining * 360) / target) : 0;
  // This is only visual interpolation. No separate countdown, React render
  // loop or per-frame storage updates. Re-read the deadline on foreground.
  useLayoutEffect(() => {
    const pointer = hand.current;
    if (
      !pointer?.animate ||
      !endsAt ||
      paused ||
      ready ||
      reduced ||
      target <= 0
    )
      return;
    let motion: Animation | undefined;
    const sync = () => {
      motion?.cancel();
      if (document.hidden) return;
      const ms = Math.max(0, endsAt - Date.now());
      const start = Math.min(360, (ms * 360) / (target * 1000));
      motion = pointer.animate(
        [{ transform: `rotate(${start}deg)` }, { transform: "rotate(0deg)" }],
        { duration: ms, fill: "forwards", easing: "linear" }
      );
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      motion?.cancel();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [endsAt, paused, ready, reduced, target]);

  return (
    <svg
      aria-hidden="true"
      className="absolute inset-0 size-full"
      viewBox="0 0 320 320"
    >
      <circle
        cx="160"
        cy="160"
        r="113"
        fill="none"
        stroke="currentColor"
        opacity=".10"
      />
      {marks.map((mark) => (
        <path
          key={mark}
          d={mark % 5 === 0 ? "M160 8V37" : "M160 8V29"}
          transform={`rotate(${mark * 4} 160 160)`}
          strokeWidth={mark % 5 === 0 ? 4.2 : 3.5}
          strokeLinecap="round"
          stroke={
            mark >= lit
              ? "var(--ds-dial-track)"
              : (mark + 2) % 5 === 0
                ? "currentColor"
                : "var(--ds-dial-accent)"
          }
        />
      ))}
      <g
        ref={hand}
        style={{
          transformOrigin: "160px 160px",
          transform: `rotate(${angle}deg)`,
        }}
      >
        <circle
          cx="160"
          cy="17"
          r="8.5"
          fill="var(--ds-dial-surface)"
          stroke="currentColor"
          strokeWidth="3.5"
        />
      </g>
    </svg>
  );
}

type Props = ClockProps & {
  open: boolean;
  revealFrom?: string;
  title?: string;
  next?: RestNextSet;
  saved?: { name: string; load: string; exercise: string };
  onClose: () => void;
  onToggle?: () => void;
  onRestart?: (duration?: number) => void;
  onExtend: (seconds: number) => void;
  onStop: () => void;
  onUndo?: () => void;
  onEdit?: () => void;
};

/** Closing the expanded view never stops or restarts the saved rest. */
export default function BetweenSets({
  open,
  revealFrom,
  title,
  onClose,
  ...props
}: Props) {
  const label = useId();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy={label}
      revealFrom={revealFrom}
      className="rest-panel z-[65] h-dvh w-full max-w-lg max-h-dvh rounded-none border-0 bg-background p-0 text-foreground dark:border-0 sm:h-auto sm:max-h-[94dvh] sm:rounded-3xl"
      overlayClassName="z-[60]"
    >
      <h2 id={label} className="sr-only">
        Between sets
      </h2>
      <Dial {...props} title={title} onClose={onClose} />
    </Dialog>
  );
}

function Dial({
  title,
  remaining,
  target,
  paused,
  endsAt,
  next,
  saved,
  onClose,
  onToggle,
  onRestart,
  onExtend,
  onStop,
  onUndo,
  onEdit,
}: Omit<Props, "open" | "revealFrom">) {
  const [options, setOptions] = useState(false);
  const ready = remaining === 0;
  const adjust = (by: number) => {
    haptic("select");
    onExtend(by);
  };
  const ControlIcon = ready ? RotateCcw : paused ? Play : Pause;
  const same = saved && saved.exercise === next?.exerciseName;
  return (
    <div className="rest-screen">
      <header className="flex items-center gap-2">
        <BrandMark className="h-[21px] text-[var(--ds-dial-accent)]" />
        <strong className="min-w-0 flex-1 text-[1.1875rem] leading-tight wrap-anywhere">
          {title || "Between sets"}
        </strong>
        <Button
          variant="secondary"
          onClick={onClose}
          className="rest-step min-w-[86px] gap-2 px-3"
        >
          Sets <List aria-hidden="true" size={18} />
        </Button>
      </header>

      <div className="rest-face">
        <RestRing
          remaining={remaining}
          target={target}
          paused={paused}
          endsAt={endsAt}
        />
        <span className="rest-kicker">{ready ? "Ready" : "Rest"}</span>
        <strong
          role="timer"
          aria-live="off"
          aria-label="Rest time remaining"
          className="rest-time font-figure tabular-nums"
        >
          {formatClock(remaining)}
        </strong>
        <span className="text-muted-foreground text-center font-medium">
          {ready
            ? "Rest complete"
            : (paused ? "Paused · " : "of ") + formatClock(target)}
        </span>
        <button
          type="button"
          className="absolute inset-[14%] rounded-full focus-visible:ring-2 focus-visible:ring-foreground"
          aria-label="Rest options and quick presets"
          aria-expanded={options}
          onClick={() => setOptions(!options)}
        />
      </div>

      <div className="rest-transport">
        <Button
          variant="secondary"
          aria-label="Remove 15 seconds of rest"
          className="rest-step"
          disabled={ready}
          onClick={() => adjust(-15)}
        >
          −15s
        </Button>
        {(onToggle || ready) && (
          <IconButton
            size="lg"
            className="rest-play"
            aria-label={
              ready ? "Restart rest" : paused ? "Resume timer" : "Pause timer"
            }
            onClick={() => {
              haptic("light");
              if (ready) {
                if (onRestart) onRestart();
                else onExtend(target || 90);
              } else onToggle?.();
            }}
            icon={
              <ControlIcon
                size={25}
                strokeWidth={ready ? 2 : 1}
                fill={ready ? "none" : "currentColor"}
                aria-hidden="true"
              />
            }
          />
        )}
        <Button
          variant="secondary"
          aria-label="Add 15 seconds of rest"
          className="rest-step"
          disabled={!ready && target >= 300}
          onClick={() => adjust(ready ? 15 : Math.min(15, 300 - target))}
        >
          +15s
        </Button>
      </div>

      {options ? (
        <div
          role="group"
          aria-label="Quick rest presets"
          className="rest-info flex flex-col justify-center gap-2"
        >
          <div className="flex flex-wrap justify-evenly">
            {onRestart &&
              presets.map((value) => (
                <Button
                  variant="ghost"
                  key={value}
                  className="px-2 font-mono tabular-nums"
                  onClick={() => {
                    haptic("select");
                    onRestart(value);
                    setOptions(false);
                  }}
                >
                  {formatClock(value)}
                </Button>
              ))}
          </div>
          <div className="flex flex-wrap justify-evenly gap-1">
            {onUndo && (
              <Button variant="secondary" onClick={onUndo}>
                Undo set
              </Button>
            )}
            <Button variant="ghost" onClick={() => setOptions(false)}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        (next || saved) && (
          <div className="rest-info">
            {next && (
              <>
                <div className="flex items-center flex-wrap justify-between gap-x-2">
                  <span className="rest-kicker text-[0.8125rem]">Up next</span>
                  <span className="text-muted-foreground text-sm font-medium">
                    {next.round ?? next.name}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  className="rest-next w-full justify-start gap-[15px] whitespace-normal rounded-xl px-0 py-1 text-left"
                  onClick={onClose}
                >
                  <ExerciseThumb
                    exerciseId={next.exerciseId}
                    className="h-[77px] w-1/4"
                  />
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    <span className="block text-[1.3125rem] font-bold leading-tight tracking-[-0.03em]">
                      {next.exerciseName ?? next.name}
                    </span>
                    <span className="mt-0.5 block text-base font-medium text-muted-foreground font-mono tabular-nums">
                      {next.load}
                      {/× *\d+$/.test(next.load) ? " reps" : ""}
                    </span>
                  </span>
                  <ChevronRight
                    className="size-[18px] text-muted-foreground"
                    aria-hidden="true"
                  />
                </Button>
              </>
            )}
            {saved && (
              <Button
                variant="ghost"
                aria-label={
                  onEdit
                    ? `${saved.name} logged, ${saved.exercise}, ${saved.load}. Edit set`
                    : undefined
                }
                className="rest-log w-full flex-wrap justify-between gap-1 whitespace-normal rounded-none border-t border-foreground/10 px-0 py-1 text-left text-sm font-medium text-muted-foreground"
                disabled={!onEdit}
                onClick={() => {
                  onClose();
                  onEdit?.();
                }}
              >
                <span className="inline-flex items-center gap-1">
                  <Check
                    className="size-[17px] text-[var(--ds-dial-done)]"
                    aria-hidden="true"
                  />
                  {saved.name} logged
                </span>
                <span className="min-w-0 wrap-anywhere">
                  {same ? "" : saved.exercise + " · "}
                  {saved.load}
                </span>
              </Button>
            )}
          </div>
        )
      )}
      <Button
        variant="neutral"
        size="lg"
        className="rest-skip w-full font-bold"
        onClick={() => {
          haptic("light");
          onStop();
        }}
      >
        {ready ? "View next set" : "Skip rest"}
      </Button>
    </div>
  );
}
