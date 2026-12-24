import { Children, Fragment, type ReactNode } from "react";
import { Info } from "lucide-react";
import { getExerciseById } from "@/lib/exercises";
import { groupLastSets, type LastSet } from "@/features/program/lastSets";
import { formatRepTarget } from "@/features/program/repTarget";
import type { ProgramExercise } from "@/features/program/programTypes";
import ExerciseThumb from "./ExerciseThumb";
import LoweredLine from "./LoweredLine";
import StretchedLine from "./StretchedLine";
import { liftUnitLabel } from "@/lib/liftLoad";
import { kitLoadIn, targetLoadIn } from "@/features/program/loadSteps";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { cn } from "@/lib/utils";

/**
 * One exercise on Train's day list: its picture, its name, the
 * prescription, and the last time it was done (DS3).
 *
 * Both of the list's renderings, the tappable rows and the drag-to-reorder
 * rows, draw through this one component. They used to carry a copy each,
 * and the copies drifted: one said "BW x 12" for a bodyweight lift's last
 * set and the other printed the engine's stored load as if it had been
 * lifted ("Last: 35 kg x 12" under a chin-up, a load a swap had handed it).
 *
 * A bodyweight lift is asked about first, in the prescription and in the
 * last sets alike: its weight is the load added to it, which the plan
 * follows (Pgm8 L6), so it reads "+10 kg", and a set with none reads "BW".
 */
export default function ExerciseRowSummary({
  exercise,
  lastSets,
  showNotes = false,
  thumbSize = "md",
  showThumb = true,
  smallPlates = false,
}: {
  exercise: Pick<
    ProgramExercise,
    | "exerciseId"
    | "name"
    | "sets"
    | "reps"
    | "baseReps"
    | "repRangeMax"
    | "progressionType"
    | "repUnit"
    | "weight"
    | "notes"
    | "lowered"
    | "stretched"
  >;
  /** Every set of the last session with this exercise that the plan reads
   *  (`lastSetsByExercise`), so a held or raised weight explains itself. */
  lastSets?: readonly LastSet[];
  /** The day's note on the exercise, under the rest. The reorder rows
   *  leave it out to stay one height while they are dragged. */
  showNotes?: boolean;
  thumbSize?: "sm" | "md";
  /** Off where the row draws the picture itself, as a button of its own:
   *  Train's drawing opens the exercise's form guide, and a button cannot
   *  sit inside the row's own. */
  showThumb?: boolean;
  /** Whether the lifter has small plates (2.5 lb / 1.25 kg steps) for
   *  snapping prescribed lb target weights to loadable steps. */
  smallPlates?: boolean;
}) {
  const liftUnit = useLiftUnit();
  const isBW = getExerciseById(exercise.exerciseId)?.equipment === "Bodyweight";
  return (
    /* The drawing gives its room to the name once the row is under 10em
       (larger text on the phone), where beside it the name read "P…"
       and the sets ran one word to a line. */
    <div className="@container flex min-w-0 flex-1 items-center gap-3">
      {showThumb && (
        <ExerciseThumb
          exerciseId={exercise.exerciseId}
          size={thumbSize}
          className="@max-[10em]:hidden"
        />
      )}
      <div className="min-w-0 flex-1">
        {/* Three lines before it is cut: at larger text on a small phone
            "Dumbbell Bench Press" read "Dumbbell Ben…", and two lines
            still cut it at double text. */}
        <p className="line-clamp-3 text-balance text-base font-semibold text-foreground">
          {exercise.name}
        </p>
        {/* The count keeps its number and word on one line, so a wrap at
            320px never leaves "3" above "sets". */}
        <Facts className="text-sm text-muted-foreground">
          <>
            <span className="whitespace-nowrap">
              <span className="font-mono">{exercise.sets}</span> sets
            </span>{" "}
            {/* The rep range may wrap before "reps": held whole, "10–15
                reps" is wider than the row at double text on a 320px
                screen. */}
            × <span className="font-mono">{formatRepTarget(exercise)}</span>
            {exercise.repUnit === "seconds" ? "" : " reps"}
          </>
          {exercise.weight > 0 ? (
            <>
              <span className="font-mono">
                {isBW ? "+" : ""}
                {targetLoadIn(
                  exercise.weight,
                  liftUnit,
                  exercise.exerciseId,
                  smallPlates
                )}
              </span>
              {` ${liftUnitLabel(liftUnit)}`}
            </>
          ) : null}
        </Facts>
        {lastSets && lastSets.length > 0 && (
          <LastSetsLine
            sets={lastSets}
            timed={exercise.repUnit === "seconds"}
            bodyweight={isBW}
            exerciseId={exercise.exerciseId}
          />
        )}
        <LoweredLine
          exercise={exercise}
          className="text-xs mt-0.5 text-muted-foreground"
        />
        <StretchedLine
          exercise={exercise}
          className="text-xs mt-0.5 text-muted-foreground"
        />
        {showNotes && exercise.notes && (
          <p className="text-xs mt-1 text-muted-foreground flex items-start gap-1">
            <Info className="size-3 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{exercise.notes}</span>
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Facts on one line with a dot between them, for facts that may themselves
 * wrap (`MetaLine` keeps each whole). A line never opens on a dot: each
 * fact carries its own at the left, drawn into a strip the box clips, so a
 * fact that moves to the next line leaves its dot out of sight. The row
 * read "· 20 kg" at 320 px.
 */
function Facts({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p className={cn("overflow-hidden", className)}>
      <span className="-ml-[0.85em] flex flex-wrap">
        {Children.toArray(children).map((fact, index) => (
          <Fragment key={index}>
            {index > 0 && " "}
            <span className="flex min-w-0">
              <span
                aria-hidden="true"
                className="w-[0.85em] shrink-0 text-center"
              >
                {index > 0 ? "· " : ""}
              </span>
              <span className="min-w-0">{fact}</span>
            </span>
          </Fragment>
        ))}
      </span>
    </p>
  );
}

/** "Last: 60 kg × 12, 12, 10"; "100 kg × 5 · 90 kg × 5, 5" where the weight
 *  changed; "BW × 12, 10" for a bodyweight lift, and "+10 kg × 8, 8" for
 *  one with load added; "45 s, 40 s" for a hold. Sets of a loaded lift saved
 *  with no weight are their reps, "10, 10 reps", as the rest band names a
 *  set with no load: there is no figure to multiply, and a dash standing
 *  in for one read "— × 10, 10" (DS11 call 2). */
function LastSetsLine({
  sets,
  timed,
  bodyweight,
  exerciseId,
}: {
  sets: readonly LastSet[];
  timed: boolean;
  bodyweight: boolean;
  exerciseId: string | undefined;
}) {
  const liftUnit = useLiftUnit();
  const reps = sets.map((set) => set.reps);
  const className = "mt-0.5 text-xs text-muted-foreground";
  if (timed)
    return (
      <p className={className}>
        Last: <Numbers values={reps} unit=" s" />
      </p>
    );
  return (
    <Facts className={className}>
      {groupLastSets(sets).map((group, index) => (
        <Fragment key={index}>
          {index === 0 ? "Last: " : null}
          {group.weightKg > 0 ? (
            <>
              <span className="font-mono">
                {bodyweight ? "+" : ""}
                {kitLoadIn(group.weightKg, liftUnit, exerciseId)}
              </span>{" "}
              {liftUnitLabel(liftUnit)} × <Numbers values={group.reps} />
            </>
          ) : bodyweight ? (
            <>
              BW × <Numbers values={group.reps} />
            </>
          ) : (
            <>
              <Numbers values={group.reps} />
              {group.reps.length === 1 && group.reps[0] === 1
                ? " rep"
                : " reps"}
            </>
          )}
        </Fragment>
      ))}
    </Facts>
  );
}

function Numbers({
  values,
  unit = "",
}: {
  values: readonly number[];
  unit?: string;
}) {
  return values.map((value, index) => (
    <Fragment key={index}>
      {index > 0 ? ", " : null}
      <span className="font-mono">{value}</span>
      {unit}
    </Fragment>
  ));
}
