/**
 * What a saved set did, in words, and equal sets in a row said once: the
 * saved workout's page and an exercise's own page write them the same way
 * ("4 × 70 kg × 8"), instead of one line a set (audit, 23 December 2026).
 */
import { formatKitLoad } from "@/features/program/loadSteps";
import { isBodyweightExerciseId } from "@/lib/exercises";
import type { LiftUnit } from "@/lib/liftLoad";
import { keepTogether } from "@/utils/formatters";

export interface SetWords {
  /** As the screen writes it. */
  shown: string;
  /** As a screen reader says it. */
  spoken: string;
}

/** What a set did, as the workout screen writes it: "60 kg × 8", "+10 kg × 8"
 *  for weighted bodyweight, a hold's seconds, or a bodyweight set's reps. */
export function setResult(
  set: { reps: number; weightKg: number },
  timed: boolean,
  unit: LiftUnit,
  exerciseId: string | undefined
): SetWords {
  const reps = set.reps || 0;
  if (timed) return { shown: `${reps} s`, spoken: `${reps} seconds` };
  const repWord = reps === 1 ? "rep" : "reps";
  if (!(set.weightKg > 0)) {
    return { shown: `${reps} ${repWord}`, spoken: `${reps} ${repWord}` };
  }
  const added = isBodyweightExerciseId(exerciseId) ? "+" : "";
  const load = formatKitLoad(set.weightKg, unit, exerciseId);
  return {
    shown: `${added}${load} × ${reps}`,
    spoken: `${added ? "plus " : ""}${load}, ${reps} ${repWord}`,
  };
}

/** A result done `count` times: "4 × 70 kg × 8". One set is its result. */
export function timesSets(count: number, result: string): string {
  return count > 1 ? `${count} × ${result}` : result;
}

/** Equal items next to each other, as one entry each: where the run starts
 *  and how long it is. The order is kept, so a set done lighter in between
 *  still splits the sets around it. */
export function groupInARow<T>(
  items: readonly T[],
  same: (a: T, b: T) => boolean
): { item: T; start: number; count: number }[] {
  const groups: { item: T; start: number; count: number }[] = [];
  items.forEach((item, i) => {
    const last = groups[groups.length - 1];
    if (last && same(last.item, item)) last.count += 1;
    else groups.push({ item, start: i, count: 1 });
  });
  return groups;
}

/**
 * A session of one exercise on one line: "4 sets · 80 kg × 8" when its sets
 * were equal (owner, 26 December 2026, §14bb), and "5 sets · top 80 kg × 8"
 * when they were not, so the two never read the same.
 */
export function sessionSetsLine(
  sets: readonly { reps: number; weightKg: number }[],
  top: { reps: number; weightKg: number },
  timed: boolean,
  unit: LiftUnit,
  exerciseId: string | undefined
): SetWords {
  const { shown, spoken } = setResult(top, timed, unit, exerciseId);
  if (sets.length === 1) return { shown, spoken };
  const equal = sets.every(
    (set) => set.reps === top.reps && set.weightKg === top.weightKg
  );
  return equal
    ? {
        shown: `${keepTogether(`${sets.length} sets`)} · ${keepTogether(shown)}`,
        spoken: `${sets.length} sets of ${spoken}`,
      }
    : {
        shown: `${keepTogether(`${sets.length} sets`)} · ${keepTogether(`top ${shown}`)}`,
        spoken: `Top set ${spoken}, of ${sets.length} sets`,
      };
}
