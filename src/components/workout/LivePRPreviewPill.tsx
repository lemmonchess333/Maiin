import { useEffect, useRef } from "react";
import { AnimatePresence, m } from "framer-motion";
import { Trophy } from "lucide-react";
import { formatKitLoad } from "@/features/program/loadSteps";
import { isBodyweightExerciseId } from "@/lib/exercises";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { haptic } from "@/lib/haptic";
import { DURATION_FAST, EASE_OUT } from "@/lib/motion";
import type { LiveSetPRPreview } from "@/lib/prTracking";

/**
 * Calm threshold preview under the active set's LoadSteppers: the moment
 * weight or reps cross the lifter's all-time best (before tapping Log set),
 * acknowledges the record attempt and ticks one light haptic detent.
 */
export default function LivePRPreviewPill({
  setKey,
  exerciseId,
  preview,
}: {
  /** Stable key for the focused set ("exerciseIndex:setIndex"). */
  setKey: string;
  exerciseId?: string;
  preview: LiveSetPRPreview | null;
}) {
  const reducedMotion = useReducedMotion();
  const liftUnit = useLiftUnit();
  const bodyweight = isBodyweightExerciseId(exerciseId);
  const active = Boolean(preview);
  const prevRef = useRef<{ setKey: string; active: boolean }>({
    setKey,
    active,
  });

  // Fire one subtle haptic detent ONLY when stepping the SAME set across the
  // threshold (never on initial render or when switching sets/exercises).
  useEffect(() => {
    const prev = prevRef.current;
    if (prev.setKey === setKey && !prev.active && active) {
      haptic("select");
    }
    prevRef.current = { setKey, active };
  }, [setKey, active]);

  return (
    <AnimatePresence initial={false}>
      {preview && (
        <m.div
          key={setKey}
          data-testid="live-pr-preview"
          initial={reducedMotion ? false : { opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
          transition={{ duration: DURATION_FAST, ease: EASE_OUT }}
          className="flex justify-center"
        >
          <span className="inline-flex items-center gap-1.5 rounded-2xl bg-achievement/15 px-3 py-1.5 text-xs font-semibold leading-snug text-achievement-strong">
            <Trophy className="size-3.5 shrink-0" aria-hidden="true" />
            <span>
              New best if completed · beats{" "}
              <span className="font-mono tabular-nums">
                {preview.previousBest.weight > 0
                  ? `${bodyweight ? "+" : ""}${formatKitLoad(
                      preview.previousBest.weight,
                      liftUnit,
                      exerciseId
                    )} × ${preview.previousBest.reps}`
                  : bodyweight
                    ? `BW × ${preview.previousBest.reps}`
                    : `${preview.previousBest.reps} reps`}
              </span>
            </span>
          </span>
        </m.div>
      )}
    </AnimatePresence>
  );
}
