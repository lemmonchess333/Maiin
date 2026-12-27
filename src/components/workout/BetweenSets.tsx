import { useId } from "react";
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
import { haptic } from "@/lib/haptic";
import { formatClock } from "@/utils/formatters";
import type { RestNextSet } from "@/lib/liftRest";

const marks = Array.from({ length: 90 }, (_, i) => i);
const presets = [60, 90, 120, 180];

/** A dial is a view of the rest. No local interval, duration or copy of
 * the saved set. Closing this view never stops or restarts the timer. */
export default function BetweenSets({
  open,
  title,
  remaining,
  target,
  paused,
  next,
  saved,
  onClose,
  onToggle,
  onExtend,
  onStop,
  onUndo,
  onEdit,
}: {
  open: boolean;
  title?: string;
  remaining: number;
  target: number;
  paused: boolean;
  next?: RestNextSet;
  saved?: { name: string; load: string; exercise: string };
  onClose: () => void;
  onToggle?: () => void;
  onExtend: (seconds: number) => void;
  onStop: () => void;
  onUndo?: () => void;
  onEdit?: () => void;
}) {
  const label = useId();
  const fraction = target > 0 ? Math.min(remaining / target, 1) : 0;
  const ready = remaining === 0;
  const adjust = (by: number) => {
    haptic("select");
    onExtend(by);
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy={label}
      className="z-[65] h-dvh w-full max-w-lg max-h-dvh rounded-none border-0 bg-background p-0 text-foreground dark:border-0 sm:h-auto sm:max-h-[94dvh] sm:rounded-3xl"
      overlayClassName="z-[60]"
    >
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-evenly gap-3 px-4 pt-[max(var(--safe-top),1rem)] sm:min-h-0 short:gap-2">
        <header className="flex items-center gap-2">
          <BrandMark className="h-5" />
          <div className="min-w-0 flex-1">
            <h2 id={label} className="text-h3 font-bold">
              Between sets
            </h2>
            {title && (
              <p className="break-words text-sm text-muted-foreground">
                {title}
              </p>
            )}
          </div>
          <Button
            variant="secondary"
            onClick={onClose}
            rightIcon={<List className="size-4" aria-hidden="true" />}
          >
            Sets
          </Button>
        </header>
        <div className="relative mx-auto aspect-square w-full max-w-[min(37dvh,19rem)]">
          <svg
            aria-hidden="true"
            className="absolute inset-0 size-full text-foreground"
            viewBox="0 0 320 320"
          >
            <circle
              cx="160"
              cy="160"
              r="113"
              fill="none"
              stroke="currentColor"
              opacity=".16"
            />
            {marks.map((mark) => (
              <path
                key={mark}
                d={mark % 5 === 0 ? "M160 8V37" : "M160 8V29"}
                transform={`rotate(${mark * 4} 160 160)`}
                className="stroke-lifting"
                strokeWidth={mark % 5 === 0 ? 4.2 : 3.5}
                strokeLinecap="round"
                opacity={mark < fraction * 90 ? 1 : 0.18}
              />
            ))}
            <g transform={`rotate(${fraction * 360} 160 160)`}>
              <circle
                cx="160"
                cy="17"
                r="8.5"
                className="fill-background stroke-foreground"
                strokeWidth="3.5"
              />
            </g>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
            <span className="text-sm font-semibold text-foreground">
              {ready ? "Ready" : paused ? "Paused" : "Rest"}
            </span>
            <strong
              role="timer"
              aria-label="Rest time remaining"
              aria-live="off"
              className="font-figure text-[clamp(1.5rem,min(14vw,7dvh),4rem)] leading-none tabular-nums"
            >
              {formatClock(remaining)}
            </strong>
            <span className="text-sm text-muted-foreground">
              {ready ? "Rest complete" : `of ${formatClock(target)}`}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-4">
          {!ready && (
            <Button
              variant="secondary"
              aria-label="Remove 15 seconds of rest"
              onClick={() => adjust(-15)}
            >
              −15 s
            </Button>
          )}
          {onToggle && !ready && (
            <IconButton
              variant="neutral"
              size="lg"
              aria-label={paused ? "Resume timer" : "Pause timer"}
              onClick={() => {
                haptic("light");
                onToggle();
              }}
              icon={
                paused ? (
                  <Play aria-hidden="true" className="size-6" />
                ) : (
                  <Pause aria-hidden="true" className="size-6" />
                )
              }
            />
          )}
          <Button
            variant="secondary"
            aria-label="Add 15 seconds of rest"
            onClick={() => adjust(15)}
          >
            +15 s
          </Button>
        </div>
        {(next || saved) && (
          <div className="rounded-3xl bg-card px-4 py-3 surface-flat">
            {next && (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-1 text-sm">
                  <span className="font-semibold text-foreground">Up next</span>
                  <span className="text-muted-foreground">
                    {next.round ?? next.name}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  className="w-full justify-start gap-3 whitespace-normal px-0 py-2 text-left"
                  onClick={onClose}
                >
                  <ExerciseThumb exerciseId={next.exerciseId} size="lg" />
                  <span className="min-w-0 flex-1 break-words">
                    <span className="block text-h3 font-bold">
                      {next.exerciseName ?? next.name}
                    </span>
                    <span className="font-mono text-base text-muted-foreground tabular-nums">
                      {next.load}
                    </span>
                  </span>
                  <ChevronRight className="size-5" aria-hidden="true" />
                </Button>
              </>
            )}
            {saved && (
              <Button
                variant="ghost"
                className="w-full flex-wrap justify-between gap-1 whitespace-normal rounded-none border-t border-border px-0 py-1 text-left text-sm"
                disabled={!onEdit}
                onClick={() => {
                  onClose();
                  onEdit?.();
                }}
              >
                <span className="inline-flex items-center gap-1">
                  <Check
                    className="size-4 text-foreground"
                    aria-hidden="true"
                  />
                  {saved.name} logged
                </span>
                <span className="min-w-0 break-words text-muted-foreground">
                  {saved.exercise} · {saved.load}
                </span>
                {onEdit && <span className="text-foreground">Edit</span>}
              </Button>
            )}
          </div>
        )}
        <div
          role="group"
          aria-label="Quick rest presets"
          className="flex flex-wrap justify-center gap-1"
        >
          {presets.map((value) => (
            <Button
              variant="ghost"
              key={value}
              className="px-3 font-mono tabular-nums"
              onClick={() => {
                adjust(value - remaining);
                onClose();
              }}
            >
              {formatClock(value)}
            </Button>
          ))}
        </div>
        <div className="sticky bottom-0 flex flex-wrap gap-2 bg-background pt-1 pb-[max(var(--safe-bottom),1rem)]">
          {onUndo && (
            <Button
              variant="secondary"
              onClick={onUndo}
              leftIcon={<RotateCcw className="size-4" aria-hidden="true" />}
            >
              Undo set
            </Button>
          )}
          <Button
            variant="neutral"
            size="lg"
            className="flex-1"
            onClick={() => {
              haptic("light");
              onStop();
            }}
          >
            {ready ? "View next set" : "Skip rest"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
