import { useRef, useLayoutEffect } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { EASE_MOVE_CSS } from "@/lib/motion";
import { Check } from "lucide-react";
import ExerciseThumb from "@/components/program/ExerciseThumb";
import type { ProgramExercise } from "@/features/program/programTypes";
import { countedSets } from "@/features/program/setLabels";
import { nextSetLoad } from "@/features/program/setLoad";
import type { LiftUnit } from "@/lib/liftLoad";
import { cn } from "@/lib/utils";

type Row = { weight: number; reps: number; type: string; completed: boolean };

/** One segment for each working round. A shorter exercise drops out of
 * later rounds. A skipped exercise does not earn a checkmark. */
export default function SupersetRounds({
  members,
  exercises,
  logs,
  round,
  position,
  letter,
  unit,
}: {
  members: number[];
  exercises: ProgramExercise[];
  logs: Row[][];
  round: number;
  position: number;
  letter: string;
  unit: LiftUnit;
}) {
  const reduced = useReducedMotion();
  const marker = useRef<HTMLSpanElement>(null);
  const previous = useRef<HTMLLIElement | null>(null);
  // Move just the highlight between measured rows. A long exercise
  // name can make one row taller than the next, especially at large text.
  useLayoutEffect(() => {
    const stripe = marker.current;
    const old = previous.current;
    const row = stripe?.closest("li") ?? null;
    previous.current = row;
    if (
      !stripe?.animate ||
      reduced ||
      !row ||
      !row.offsetHeight ||
      !old?.isConnected ||
      old === row
    )
      return;
    const move = stripe.animate(
      [
        {
          transform: `translateY(${old.offsetTop - row.offsetTop}px) scaleY(${old.offsetHeight / row.offsetHeight})`,
        },
        { transform: "none" },
      ],
      { duration: 415, easing: EASE_MOVE_CSS }
    );
    return () => move.cancel();
  }, [position, letter, reduced]);
  const movements = members.map((i) => ({
    exercise: exercises[i],
    sets: countedSets(logs[i] ?? []),
  }));
  const rounds = Math.max(...movements.map((movement) => movement.sets.length));
  if (!rounds) return null;
  return (
    <section aria-label="Superset rounds" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1 text-sm font-semibold">
        <span className="text-foreground">Superset {letter}</span>
        <span>
          Round {round} of {rounds}
        </span>
      </div>
      <div aria-hidden="true" className="flex gap-1">
        {Array.from({ length: rounds }, (_, i) => {
          const rows = movements.flatMap(({ sets }) =>
            sets[i] ? [sets[i]] : []
          );
          const done = rows.filter((row) => row.completed).length;
          return (
            <span
              key={i}
              className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/15"
            >
              <span
                data-round={i + 1}
                className="block h-full bg-lifting motion-safe:transition-[width] duration-300"
                style={{ width: `${(done / rows.length) * 100}%` }}
              />
            </span>
          );
        })}
      </div>
      <ol className="relative rounded-2xl bg-card surface-flat">
        {movements.map(({ exercise, sets }, i) => {
          const set = sets[round - 1];
          const active = i === position;
          const state = !set
            ? "No set"
            : set.completed
              ? "Done"
              : active
                ? "Now"
                : "Next";
          return (
            <li
              key={exercise.instanceId}
              aria-current={active ? "step" : undefined}
              className="relative isolate flex items-center gap-2 rounded-2xl px-3 py-1.5"
            >
              {active && (
                <span
                  aria-hidden="true"
                  ref={marker}
                  className="pointer-events-none absolute inset-0 -z-10 origin-top rounded-2xl bg-lifting/15"
                />
              )}
              <span className="flex w-6 shrink-0 items-center justify-center text-sm font-semibold text-foreground">
                {set?.completed ? (
                  <Check
                    className="size-5 text-foreground"
                    aria-hidden="true"
                  />
                ) : (
                  `${letter}${i + 1}`
                )}
              </span>
              <ExerciseThumb
                exerciseId={exercise.exerciseId}
                size="sm"
                className="short:hidden"
              />
              <div className="min-w-0 flex-1 break-words">
                <p className="text-base font-semibold">{exercise.name}</p>
                {set && (
                  <p className="text-sm font-mono tabular-nums text-muted-foreground">
                    {nextSetLoad(set, exercise, unit) || "Enter reps"}
                  </p>
                )}
              </div>
              <span
                className={cn(
                  "text-sm font-semibold",
                  active ? "text-foreground" : "text-muted-foreground"
                )}
              >
                {state}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
