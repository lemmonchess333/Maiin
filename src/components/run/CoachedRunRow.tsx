import { useState } from "react";
import { AudioLines, Check, ChevronDown } from "lucide-react";
import Button from "@/components/ui/Button";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { coachRecorded } from "@/lib/coachPlayer";
import { COACHED_RUNS, coachedRunOf, type CoachedRun } from "@/lib/coachedRun";
import { COACHES, type CoachVoice } from "@/lib/coachVoice";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";

/**
 * The run setup's "Guided run" row, off until one is picked, and the sheet
 * that lists them. It sits in a grouped card, like the shoe's.
 */
export default function CoachedRunRow({
  value,
  onChange,
  voice,
}: {
  /** The guided run's id, or nothing for off. */
  value: string | null | undefined;
  onChange: (run: CoachedRun | null) => void;
  /** Who will talk, or null before the person has been asked. */
  voice: CoachVoice | null;
}) {
  const [open, setOpen] = useState(false);
  const picked = coachedRunOf(value);
  const coach = COACHES.find((c) => c.id === voice);
  const talker =
    coach?.name ?? (voice === "phone" ? "Your phone’s voice" : "Your coach");

  const pick = (run: CoachedRun | null) => {
    haptic("select");
    if (run?.id !== picked?.id) onChange(run);
    setOpen(false);
  };

  return (
    <>
      <Button
        variant="ghost"
        fullWidth
        aria-label={`Guided run: ${picked?.name ?? "Off"}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          haptic("light");
          setOpen(true);
        }}
        className="h-auto min-h-[48px] flex-wrap justify-between gap-x-3 gap-y-1 rounded-none px-4 py-3 text-left font-normal whitespace-normal"
      >
        <span className="flex items-center gap-3">
          <AudioLines
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="text-sm font-medium text-foreground">
            Guided run
          </span>
        </span>
        <span className="ml-auto flex items-center gap-2">
          <span
            className={cn(
              "text-sm",
              picked ? "text-foreground" : "text-muted-foreground"
            )}
          >
            {picked?.name ?? "Off"}
          </span>
          <ChevronDown
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </span>
      </Button>

      <BottomSheet
        open={open}
        onOpenChange={setOpen}
        title="Guided run"
        description={`${talker} talks you through it, between your usual cues. Pause and the talking waits.`}
      >
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-3">
          <div className="overflow-hidden rounded-2xl bg-card surface-flat">
            {[null, ...COACHED_RUNS].map((run) => {
              const selected = (run?.id ?? null) === (picked?.id ?? null);
              const unread = run && coach && !coachRecorded(coach.id, run);
              return (
                <Button
                  key={run?.id ?? "off"}
                  variant="ghost"
                  fullWidth
                  aria-pressed={selected}
                  onClick={() => pick(run)}
                  className="row-divider h-auto min-h-[52px] justify-between gap-3 rounded-none [--row-start:16px] px-4 py-3 text-left font-normal whitespace-normal"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-foreground">
                      {run?.name ?? "Off"}
                    </span>
                    {run && (
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {run.minutes} min · {run.about}
                      </span>
                    )}
                    {unread && (
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        In your phone’s voice for now
                      </span>
                    )}
                  </span>
                  {selected && (
                    <Check
                      className="size-4 shrink-0 text-foreground"
                      aria-hidden="true"
                    />
                  )}
                </Button>
              );
            })}
          </div>
        </div>
      </BottomSheet>
    </>
  );
}
