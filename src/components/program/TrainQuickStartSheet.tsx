import { Suspense, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bookmark, ChevronRight, Plus, Timer } from "lucide-react";
import { BikeIcon, RunIcon } from "@/components/icons/TroposIcons";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { EMPTY_WORKOUT_PATH } from "@/features/program/emptyWorkout";
import { CIRCUIT_PATH } from "@/features/circuit/circuitPath";
import { useUid } from "@/lib/auth";
import { haptic } from "@/lib/haptic";
import { lazyRetry } from "@/lib/lazyRetry";
import { listSavedRoutines } from "@/lib/savedRoutines";
const SavedRoutinesSection = lazyRetry(() => import("./SavedRoutinesSection"));

const CrossTrainingSheet = lazyRetry(
  () => import("@/components/run/CrossTrainingSheet")
);

interface TrainQuickStartSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  weightKg: number | null;
  todayKey: string;
}

/**
 * Single Quick Start sheet opened from Train's `+` header action.
 *
 * Consolidates every off-plan training entry (Empty workout, Free run,
 * Circuit, Saved routines, Cross-training) into one calm iOS-style sheet
 * instead of stacking 5 separate footer cards/links at the bottom of Train.
 */
export default function TrainQuickStartSheet({
  open,
  onOpenChange,
  weightKg,
  todayKey,
}: TrainQuickStartSheetProps) {
  const navigate = useNavigate();
  const uid = useUid();
  const [routinesOpen, setRoutinesOpen] = useState(false);
  const [crossTrainingOpen, setCrossTrainingOpen] = useState(false);
  const [savedCount, setSavedCount] = useState<number | null>(null);

  useEffect(() => {
    if (!open || !uid) return;
    let cancelled = false;
    void listSavedRoutines(uid)
      .then((items) => {
        if (!cancelled) setSavedCount(items.length);
      })
      .catch(() => {
        // Non-fatal: the Saved routines sheet shows its own retry state.
      });
    return () => {
      cancelled = true;
    };
  }, [open, uid]);

  const routinesSubtitle =
    savedCount !== null && savedCount > 0
      ? `${savedCount} ${savedCount === 1 ? "saved routine" : "saved routines"}`
      : "Your reusable workouts";

  const go = (path: string) => {
    haptic("light");
    onOpenChange(false);
    navigate(path);
  };

  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={onOpenChange}
        title="Quick start"
        description="Log a session outside your plan."
        maxHeight="max-h-[82dvh]"
      >
        <div className="overflow-y-auto px-2 pt-1 pb-4 space-y-1">
          <Button
            variant="ghost"
            fullWidth
            onClick={() => go(EMPTY_WORKOUT_PATH)}
            className="min-h-[52px] justify-start gap-3 rounded-xl px-2 py-3 text-left font-normal hover:bg-muted"
          >
            <Plus
              className="size-5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-foreground">
                Empty workout
              </span>
              <span className="block text-xs text-muted-foreground">
                Add exercises as you go
              </span>
            </span>
            <ChevronRight
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </Button>

          <Button
            variant="ghost"
            fullWidth
            onClick={() => go("/run?type=freerun")}
            className="min-h-[52px] justify-start gap-3 rounded-xl px-2 py-3 text-left font-normal hover:bg-muted"
          >
            <RunIcon
              className="size-5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-foreground">
                Free run
              </span>
              <span className="block text-xs text-muted-foreground">
                GPS or treadmill run outside the plan
              </span>
            </span>
            <ChevronRight
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </Button>

          <Button
            variant="ghost"
            fullWidth
            onClick={() => go(CIRCUIT_PATH)}
            className="min-h-[52px] justify-start gap-3 rounded-xl px-2 py-3 text-left font-normal hover:bg-muted"
          >
            <Timer
              className="size-5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-foreground">
                Circuit
              </span>
              <span className="block text-xs text-muted-foreground">
                Work and rest on a clock, 10 to 30 min
              </span>
            </span>
            <ChevronRight
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </Button>

          {uid && (
            <Button
              variant="ghost"
              fullWidth
              onClick={() => {
                haptic("light");
                onOpenChange(false);
                setRoutinesOpen(true);
              }}
              aria-haspopup="dialog"
              className="min-h-[52px] justify-start gap-3 rounded-xl px-2 py-3 text-left font-normal hover:bg-muted"
            >
              <Bookmark
                className="size-5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">
                  Saved routines
                </span>
                <span className="block text-xs text-muted-foreground">
                  {routinesSubtitle}
                </span>
              </span>
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </Button>
          )}

          {uid && (
            <Button
              variant="ghost"
              fullWidth
              onClick={() => {
                haptic("light");
                onOpenChange(false);
                setCrossTrainingOpen(true);
              }}
              aria-haspopup="dialog"
              className="min-h-[52px] justify-start gap-3 rounded-xl px-2 py-3 text-left font-normal hover:bg-muted"
            >
              <BikeIcon
                className="size-5 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-foreground">
                  Cross-training
                </span>
                <span className="block text-xs text-muted-foreground">
                  Log bike, swim, or row aerobic load
                </span>
              </span>
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </Button>
          )}
        </div>
      </BottomSheet>

      {uid && (
        <BottomSheet
          open={routinesOpen}
          onOpenChange={setRoutinesOpen}
          title="Saved routines"
          description="Run, edit or build reusable workouts."
          maxHeight="max-h-[82dvh]"
        >
          <div className="flex-1 min-h-0 overflow-y-auto px-[16px] pt-2 pb-4">
            {routinesOpen && (
              <Suspense fallback={null}>
                <SavedRoutinesSection embedded onCountChange={setSavedCount} />
              </Suspense>
            )}
          </div>
        </BottomSheet>
      )}

      {uid && crossTrainingOpen && (
        <Suspense fallback={null}>
          <CrossTrainingSheet
            open
            onClose={() => setCrossTrainingOpen(false)}
            uid={uid}
            weightKg={weightKg}
            defaultDateKey={todayKey}
          />
        </Suspense>
      )}
    </>
  );
}
