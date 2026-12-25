import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { optionTile } from "@/components/ui/buttonClasses";
import {
  EXERCISE_REST_PRESETS,
  formatRestChipLabel,
} from "@/lib/exerciseRestOverrides";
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
          ? `Warm-ups rest ${formatRestChipLabel(warmupSeconds)}. This is the rest after your working sets, saved on this device.`
          : "Saved for this exercise on this device."
      }
    >
      <div className="space-y-4 px-4 pt-4">
        <Button
          variant="outline"
          fullWidth
          onClick={() => choose(null)}
          aria-pressed={overrideSeconds === null}
          className={cn(
            "justify-between rounded-xl px-4 text-left text-sm",
            optionTile(overrideSeconds === null, "sheet"),
            overrideSeconds === null ? "font-semibold" : "font-normal"
          )}
        >
          <span>Plan default</span>
          <span className="text-muted-foreground">
            {formatRestChipLabel(defaultSeconds)}
          </span>
        </Button>

        <div className="grid grid-cols-4 gap-2">
          {EXERCISE_REST_PRESETS.map((seconds) => {
            const active = overrideSeconds === seconds;
            return (
              <Button
                key={seconds}
                variant="outline"
                onClick={() => choose(seconds)}
                aria-pressed={active}
                className={cn(
                  "rounded-xl px-2 text-sm",
                  optionTile(active, "sheet"),
                  active ? "font-semibold" : "font-normal"
                )}
              >
                {formatRestChipLabel(seconds)}
              </Button>
            );
          })}
        </div>

        <Button variant="ghost" fullWidth onClick={onClose}>
          Done
        </Button>
      </div>
    </BottomSheet>
  );
}
