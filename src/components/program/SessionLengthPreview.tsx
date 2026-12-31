import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";
import ExerciseThumb from "./ExerciseThumb";
import type { WorkoutDay } from "@/features/program/programTypes";
import type { RestContext } from "@/features/program/restTime";
import {
  sessionLengthChoices,
  type ExpressPlan,
  type SessionVariant,
} from "@/features/program/expressSession";
import { cn } from "@/lib/utils";

type Props = {
  day: WorkoutDay;
  rest: RestContext;
  usual: ExpressPlan | null;
  onStart: (variant: SessionVariant) => void;
};
const count = (p: ExpressPlan) => p.exercises.reduce((n, e) => n + e.sets, 0);

export default function SessionLengthPreview({
  day,
  rest,
  usual,
  onStart,
}: Props) {
  const choices = useMemo(
    () => sessionLengthChoices(day, rest, usual),
    [day, rest, usual]
  );
  const [pick, setPick] = useState<SessionVariant | null>(null);
  if (choices.length < 2) return null;
  const plan = choices.find((p) => p.variant === pick) ?? choices[0];
  const changed = plan !== choices[0];
  // The full programme is already just below, with weights and reps.
  // Keep the preview when a shorter session changes what will be done.
  const preview =
    changed ||
    plan.trim.droppedExercises.length > 0 ||
    plan.trim.reducedSets.length > 0;
  const minutes = plan.estimatedMinutes;
  // Match by slot, falling back to exercise id in order for old plans.
  const remaining = [...plan.exercises];
  const rows = day.exercises.map((ex) => {
    const i = remaining.findIndex((item) =>
      ex.instanceId
        ? item.instanceId === ex.instanceId
        : item.exerciseId === ex.exerciseId
    );
    return { ex, sets: i < 0 ? 0 : remaining.splice(i, 1)[0].sets };
  });
  return (
    <section
      className="space-y-3 rounded-2xl bg-card p-4 surface-flat"
      aria-label="Workout length"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <h3 className="text-sm font-semibold">Time today</h3>
        <span
          role="status"
          className="text-xs text-muted-foreground font-mono tabular-nums"
        >
          About {minutes} min · {count(plan)} working sets
        </span>
      </div>
      <SegmentedControl<SessionVariant>
        ariaLabel="Preview a session length"
        layout="fill-wrap"
        clipLabels
        options={choices.map((p, i) => ({
          value: p.variant,
          label:
            i === 0 ? (usual ? "Usual" : "Full") : p.estimatedMinutes + " min",
        }))}
        value={plan.variant}
        onChange={setPick}
      />
      {/* Keep names full width when enlarged type leaves too little space
          between the picture and the set count. The same bars stay mounted. */}
      <ul hidden={!preview} className="@container space-y-2">
        {rows.map(({ ex, sets }, i) => (
          <li
            key={ex.instanceId ?? i}
            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 @max-[16rem]:grid-cols-[auto_minmax(0,1fr)] @max-[16rem]:gap-x-2"
          >
            <ExerciseThumb
              exerciseId={ex.exerciseId}
              size="sm"
              className="@max-[16rem]:row-span-2 @max-[16rem]:row-start-2 @max-[16rem]:size-8"
            />
            <div className="min-w-0 @max-[16rem]:contents">
              <p
                className={cn(
                  "text-sm font-semibold break-words @max-[16rem]:col-span-full @max-[16rem]:row-start-1",
                  !sets && "text-muted-foreground"
                )}
              >
                {ex.name}
              </p>
              <span
                aria-hidden="true"
                className="mt-1 flex gap-1 @max-[16rem]:col-start-2 @max-[16rem]:row-start-3 @max-[16rem]:mt-0"
              >
                {Array.from({ length: Math.min(ex.sets, 24) }, (_, n) => (
                  <span
                    key={n}
                    className="h-1.5 max-w-8 flex-1 rounded-full bg-muted"
                  >
                    <span
                      className={cn(
                        "block size-full origin-left rounded-full bg-lifting motion-safe:transition-transform motion-safe:duration-[335ms]",
                        n >= sets && "scale-x-0"
                      )}
                    />
                  </span>
                ))}
              </span>
            </div>
            <span className="text-sm font-mono tabular-nums @max-[16rem]:col-start-2 @max-[16rem]:row-start-2">
              {sets ? sets + (sets === 1 ? " set" : " sets") : "Skipped"}
            </span>
          </li>
        ))}
      </ul>
      {changed && (
        <>
          <p className="text-xs text-muted-foreground">
            For this workout only. Your plan, warm-up and rest times stay the
            same.
          </p>
          <Button fullWidth onClick={() => onStart(plan.variant)}>
            Use {minutes} min today
          </Button>
        </>
      )}
    </section>
  );
}
