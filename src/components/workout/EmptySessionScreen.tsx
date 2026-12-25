import { useMemo, type ReactNode } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Skeleton } from "@/components/LoadingSkeleton";
import SectionLabel from "@/components/ui/SectionLabel";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import { useCustomExercises } from "@/lib/customExercises";
import { useWorkouts } from "@/hooks/useWorkouts";
import { useUidForStorageKey } from "@/lib/auth";
import { EXERCISES, getExerciseById, type Exercise } from "@/lib/exercises";
import { recentExercises } from "@/lib/recentExercises";
import { joinFacts } from "@/utils/formatters";

const RECENT_LIMIT = 5;

/** What most first exercises are, for someone with nothing logged: one for
 *  each way a body moves, and each has a drawing. */
const STARTS = [
  "squat",
  "bench-press",
  "barbell-row",
  "deadlift",
  "overhead-press",
  "pull-ups",
].flatMap((id) => getExerciseById(id) ?? []);

/**
 * The workout screen while a session has no exercises yet: an empty
 * workout (Mob1 call 1), or a day with nothing in it. It asks what comes
 * first and offers the answers most likely to be right, each one tap: the
 * exercises trained last, or six to start on. It was a grey dumbbell in
 * the middle of an empty screen, three taps from the first set. Loaded
 * only when it is needed, as most sessions never show it.
 */
export default function EmptySessionScreen({
  title,
  onClose,
  onAdd,
  onPick,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Opens every exercise. */
  onAdd: () => void;
  /** Adds this one. */
  onPick: (exercise: Exercise) => void;
  /** The exercise picker, while it is open. */
  children?: ReactNode;
}) {
  const { workouts, loading } = useWorkouts();
  const { exercises: custom } = useCustomExercises(useUidForStorageKey());
  const recent = useMemo(
    () => recentExercises(workouts, [...custom, ...EXERCISES], RECENT_LIMIT),
    [workouts, custom]
  );
  const offered = recent.length > 0 ? recent : STARTS;

  return (
    <div className="fixed inset-0 z-50 bg-background flex flex-col pt-[var(--safe-top)] safe-area-pb pl-[var(--safe-left)] pr-[var(--safe-right)]">
      <div className="flex items-center justify-between gap-3 px-4 py-2">
        <p
          role="heading"
          aria-level={1}
          className="min-w-0 truncate text-base font-bold text-foreground"
        >
          {title}
        </p>
        <IconButton
          variant="ghost"
          aria-label="Close workout"
          onClick={onClose}
          className="-mr-3"
          icon={<ChevronDown className="size-5 text-muted-foreground" />}
        />
      </div>
      <div className="flex-1 overflow-y-auto px-4 pb-6 pt-4">
        <h2 className="text-h2 font-extrabold text-foreground">
          What are you training first?
        </h2>
        {/* Rows' own shapes until the workouts are read: the six starts
            shown first would change to the recent ones under a thumb. */}
        {loading ? (
          <div className="space-y-px pt-[52px]" aria-hidden="true">
            {STARTS.slice(0, RECENT_LIMIT).map((start, row) => (
              <Skeleton
                key={start.id}
                className="h-16 first:rounded-t-2xl last:rounded-b-2xl rounded-none"
                stagger={row}
              />
            ))}
          </div>
        ) : (
          <>
            <SectionLabel className="pb-2 pt-6">
              {recent.length > 0 ? "Recent" : "Places to start"}
            </SectionLabel>
            <ul className="@container overflow-hidden rounded-2xl bg-card surface-flat">
              {offered.map((exercise) => (
                <li
                  key={exercise.id}
                  className="row-divider [--row-start:calc(16px+3.75rem)] @max-[12rem]:[--row-start:16px]"
                >
                  <button
                    type="button"
                    aria-label={`Add ${exercise.name}`}
                    onClick={() => onPick(exercise)}
                    className="flex min-h-[64px] w-full items-center gap-3 px-[16px] py-2 text-left active:bg-foreground/5"
                  >
                    {/* At the largest text sizes the name needs the picture's
                        room, as in the picker: a word was broken in two. */}
                    <span className="shrink-0 @max-[12rem]:hidden">
                      <ExerciseThumb exerciseId={exercise.id} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-base font-semibold text-foreground">
                        {exercise.name}
                      </span>
                      <span className="block text-sm text-muted-foreground">
                        {joinFacts([exercise.muscleGroup, exercise.equipment])}
                      </span>
                    </span>
                    {/* The disc the exercise picker's own rows add with, in px
                        as there, so larger text is the name's. */}
                    <span
                      aria-hidden="true"
                      className="flex size-[32px] shrink-0 items-center justify-center rounded-full bg-muted dark:bg-transparent"
                    >
                      <Plus className="size-[16px] text-foreground dark:size-[20px] dark:text-muted-foreground" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="px-4 py-3 border-t border-border/50 bg-background">
        <Button
          size="lg"
          fullWidth
          onClick={onAdd}
          leftIcon={<Plus className="size-4" aria-hidden="true" />}
        >
          Add exercise
        </Button>
      </div>
      {children}
    </div>
  );
}
