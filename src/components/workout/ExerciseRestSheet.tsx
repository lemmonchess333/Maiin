import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { optionTile } from "@/components/ui/buttonClasses";
import { EXERCISE_REST_PRESETS } from "@/lib/exerciseRestOverrides";
import { formatClock } from "@/utils/formatters";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";

interface ExerciseRestSheetProps {
  open: boolean;
  exerciseName: string;
  defaultSeconds: number;
  overrideSeconds: number | null;
  /** The set in hand is a warm-up, and how long its own rest is: the
   *  button that opened this said that time, and the sheet sets the other. */
  warmupSeconds?: number;
  onSelect: (seconds: number | null) => void;
  onClose: () => void;
}

export default function ExerciseRestSheet({
  open,
  exerciseName,
  defaultSeconds,
  overrideSeconds,
  warmupSeconds,
  onSelect,
  onClose,
}: ExerciseRestSheetProps) {
  const choose = (seconds: number | null) => {
    haptic("light");
    onSelect(seconds);
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={`Rest for ${exerciseName}`}
      description={
        warmupSeconds
          ? `Warm-ups rest ${formatClock(warmupSeconds)}. This is the rest after your working sets, saved on this device.`
          : "Saved for this exercise on this device."
      }
    >
      <div className="@container min-h-0 space-y-3 overflow-y-auto px-4 pb-6 pt-4">
        <Button
          variant="outline"
          fullWidth
          onClick={() => choose(null)}
          aria-pressed={overrideSeconds === null}
          className={cn(
            "h-auto min-h-[52px] justify-between rounded-xl px-[16px] text-left text-base font-semibold",
            optionTile(overrideSeconds === null, "sheet")
          )}
        >
          <span>Plan default</span>
          <span className="font-mono tabular-nums">
            {formatClock(defaultSeconds)}
          </span>
        </Button>

        {/* Two to a row at the largest text, where four spilled over their
            tiles. */}
        <div className="grid grid-cols-4 gap-2 @max-[12rem]:grid-cols-2">
          {EXERCISE_REST_PRESETS.map((seconds) => {
            const active = overrideSeconds === seconds;
            return (
              <Button
                key={seconds}
                variant="outline"
                onClick={() => choose(seconds)}
                aria-pressed={active}
                className={cn(
                  "h-auto min-h-[52px] rounded-xl px-[4px] font-mono text-base font-semibold tabular-nums",
                  optionTile(active, "sheet")
                )}
              >
                {formatClock(seconds)}
              </Button>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}
