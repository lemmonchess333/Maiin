import { useEffect, useState } from "react";
import { Bookmark, ChevronRight } from "lucide-react";
import { useUid } from "@/lib/auth";
import { haptic } from "@/lib/haptic";
import { listSavedRoutines } from "@/lib/savedRoutines";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import SectionLabel from "@/components/ui/SectionLabel";
import EmptyWorkoutEntry from "./EmptyWorkoutEntry";
import CircuitEntry from "./CircuitEntry";
import SavedRoutinesSection from "./SavedRoutinesSection";

/**
 * Grouped secondary-workout card at the foot of Train's Lift tab.
 *
 * Replaces three separate boxed cards + a standalone section header with
 * one calm iOS-style hairline-grouped list (`Empty workout`, `Circuit`,
 * `Saved routines`) using unboxed icons. Saved routines open in a clean
 * sheet on demand rather than permanently occupying screen real estate.
 */
export default function OtherTrainingWaysCard() {
  const uid = useUid();
  const [routinesOpen, setRoutinesOpen] = useState(false);
  const [savedCount, setSavedCount] = useState<number | null>(null);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    void listSavedRoutines(uid)
      .then((items) => {
        if (!cancelled) setSavedCount(items.length);
      })
      .catch(() => {
        // Non-fatal: the sheet displays full retry/error state when opened.
      });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const routinesSubtitle =
    savedCount !== null && savedCount > 0
      ? `${savedCount} ${savedCount === 1 ? "saved routine" : "saved routines"}`
      : "Your reusable workouts.";

  return (
    <section className="pt-6 space-y-2" aria-label="Other ways to train">
      <SectionLabel>Other ways to train</SectionLabel>
      <div className="overflow-hidden rounded-2xl bg-card surface-flat *:row-divider *:[--row-start:2.75rem]">
        <EmptyWorkoutEntry embedded />
        <CircuitEntry embedded />
        {uid && (
          <Button
            variant="ghost"
            fullWidth
            onClick={() => {
              haptic("light");
              setRoutinesOpen(true);
            }}
            aria-haspopup="dialog"
            className="min-h-[52px] justify-start gap-3 rounded-none px-4 py-3 text-left font-normal hover:bg-muted/40 active:bg-muted/60 active:scale-100 focus-visible:ring-inset"
          >
            <Bookmark
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-foreground">
                Saved routines
              </span>{" "}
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
      </div>

      {uid && (
        <BottomSheet
          open={routinesOpen}
          onOpenChange={setRoutinesOpen}
          title="Saved routines"
          description="Run, edit or build reusable workouts."
          maxHeight="max-h-[82dvh]"
        >
          <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-2 pb-4">
            {routinesOpen && (
              <SavedRoutinesSection embedded onCountChange={setSavedCount} />
            )}
          </div>
        </BottomSheet>
      )}
    </section>
  );
}
