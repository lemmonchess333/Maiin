import { useCallback, useState } from "react";
import { Play } from "lucide-react";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { draftRoutineId } from "@/features/program/routineSession";
import { nextSetLoad } from "@/features/program/setLoad";
import { useSessionsInFlight } from "@/hooks/useSessionsInFlight";
import { haptic } from "@/lib/haptic";
import { sessionWork, workFigure } from "@/lib/liftFigures";
import type { LiftUnit } from "@/lib/liftLoad";
import { routineDraftResumable } from "@/lib/sessionsInFlight";
import type { UnfinishedWorkout } from "@/lib/unfinishedWorkout";
import { formatClock } from "@/utils/formatters";

/** "7/16 sets · 18:24 · 2,940 kg lifted". */
function facts({ done, total, draft }: UnfinishedWorkout, unit: LiftUnit) {
  const { volumeKg, reps } = sessionWork(
    draft.setLogs,
    draft.prescription?.exercises ?? []
  );
  const work = volumeKg > 0 ? workFigure(volumeKg, reps, unit) : null;
  return [
    ...(total > 0 ? [`${done}/${total} sets`] : []),
    formatClock(draft.elapsedSeconds),
    ...(work ? [`${work.format(work.to)} ${work.unit}`] : []),
  ].join(" · ");
}

/**
 * A workout left unfinished, asked about as one is opened: this one, opened
 * from somewhere that is not Resume, or another (owner, 26 December 2026,
 * DESIGN_DECISIONS §14bd). It names the workout, how far it got and the set
 * it goes back to.
 *
 * Discard is the quiet line under the buttons and asks first: "Start fresh"
 * was a button of Resume's size beside it, and one tap threw every set away.
 * Two workouts can be half done at once, so the one being opened can start
 * with the other kept (`starting`).
 *
 * The close button and the backdrop go back to where the person was.
 */
export default function ResumeWorkoutSheet({
  workout,
  unit,
  starting,
  onResume,
  onStart,
  onDiscard,
  onClose,
}: {
  workout: UnfinishedWorkout;
  unit: LiftUnit;
  /** The other workout being opened over it ("Push A"); absent when the one
   *  opened is the unfinished one. */
  starting?: string;
  onResume: () => void;
  onStart?: () => void;
  onDiscard: () => void;
  onClose: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const focusOnShow = useCallback(
    (button: HTMLButtonElement | null) => button?.focus(),
    []
  );
  const { name, done, next } = workout;
  const load = next ? nextSetLoad(next, next, unit) : "";
  return (
    <>
      <BottomSheet
        open
        onOpenChange={(open) => {
          // Backing out of the question is back to Resume, never a delete.
          if (!open && !asking) onClose();
        }}
        title={`Resume ${name}?`}
        description={facts(workout, unit)}
        className="z-[60]"
        overlayClassName="z-[60]"
      >
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-[calc(var(--safe-bottom)+0.75rem)]">
          {next && (
            <Card
              tone="flat"
              padded={false}
              className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 p-[14px]"
            >
              <ExerciseThumb
                exerciseId={next.exerciseId || next.name}
                className="h-[84px] w-[108px] rounded-none"
              />
              {/* Under the drawing once the words no longer fit beside it. */}
              <div className="min-w-0 flex-[1_1_8.5em]">
                <p className="text-sm font-semibold text-lifting-strong">
                  <InlineNumerals>
                    {`Next · ${next.place.toLowerCase()}`}
                  </InlineNumerals>
                </p>
                <p className="text-h3 font-bold break-words">{next.name}</p>
                {load && (
                  <p className="text-base font-semibold">
                    <InlineNumerals>{load}</InlineNumerals>
                  </p>
                )}
              </div>
            </Card>
          )}
          <Button
            ref={focusOnShow}
            variant="neutral"
            size="lg"
            fullWidth
            className="mt-4"
            leftIcon={
              <Play className="size-[17px] fill-current" aria-hidden="true" />
            }
            onClick={() => {
              haptic("light");
              onResume();
            }}
          >
            Resume workout
          </Button>
          {onStart && (
            <Button
              variant="secondary"
              size="lg"
              fullWidth
              className="mt-2.5"
              onClick={() => {
                haptic("light");
                onStart();
              }}
            >
              <span className="min-w-0 truncate">{`Start ${starting}`}</span>
            </Button>
          )}
          <Button
            variant="ghost"
            fullWidth
            className="mt-1 text-sm font-medium text-destructive-strong"
            onClick={() => {
              haptic("light");
              setAsking(true);
            }}
          >
            Discard workout…
          </Button>
        </div>
      </BottomSheet>
      <ConfirmDialog
        open={asking}
        overSheet
        underFinger
        title={`Delete ${name}?`}
        description={
          done > 0
            ? `The ${done === 1 ? "set" : `${done} sets`} you logged will be deleted. This can’t be undone.`
            : "What you entered will be deleted. This can’t be undone."
        }
        cancelLabel="Keep workout"
        confirmLabel={starting ? "Delete workout" : "Delete and start fresh"}
        destructive
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          onDiscard();
        }}
      />
    </>
  );
}

/**
 * The same over another workout, once it is known that Resume would open it
 * as it was left: a routine edited or deleted since builds another session,
 * and only its own document says so.
 */
export function OtherWorkoutSheet({
  uid,
  ...props
}: { uid: string } & Parameters<typeof ResumeWorkoutSheet>[0]) {
  const { routines } = useSessionsInFlight(uid);
  const { draft } = props.workout;
  if (draftRoutineId(draft) && !routineDraftResumable(draft, routines))
    return null;
  return <ResumeWorkoutSheet {...props} />;
}
