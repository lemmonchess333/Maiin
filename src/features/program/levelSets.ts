/**
 * The lift plan editor's offer when the level goes up (Eng1 call 6, 28
 * November 2026): update the supporting lifts' sets for the new level, or
 * keep them. Asked once, in the save that moves the level, and never again
 * for it: the person's answer is the save.
 *
 * Offered only where the update changes something and the plan's sets are
 * its own: a plan fitted to a length, in an ordinary week. A lighter week,
 * a race week or a first week back holds fewer sets than the plan's own
 * (as Lift15's re-fit reads it), and a save that also changes the session
 * length re-fits every lift to the new level already (`refitSessionsToTime`).
 */
import { toExperience } from "./experienceModel";
import { supportingSetsForLevel } from "./sessionFit";
import type { ProgramState } from "./programTypes";

export interface LevelSetsOffer {
  /** How many supporting lifts gain sets. */
  raised: number;
  /** The sets most of them go to. */
  sets: number;
  /** The session length they are fitted to. */
  minutes: number;
}

/** Whether a plan's week is its own: not lighter, not a race week, not a
 *  first week back. */
export function isOrdinaryWeek(
  state: Pick<ProgramState, "currentPhase" | "raceWeek" | "easingBack">
): boolean {
  return (
    state.currentPhase !== "deload" &&
    state.raceWeek === undefined &&
    (state.easingBack?.weeksLeft ?? 0) <= 0
  );
}

/** The workouts with the supporting lifts' sets for the new level, and what
 *  changes, or null when there is nothing to offer. */
export function levelSetsUpdate(
  state:
    | Pick<
        ProgramState,
        | "workouts"
        | "sessionMinutes"
        | "currentPhase"
        | "raceWeek"
        | "easingBack"
        | "settings"
      >
    | null
    | undefined,
  from: string | undefined,
  to: string | undefined
): (LevelSetsOffer & { workouts: ProgramState["workouts"] }) | null {
  if (!state || state.workouts.length === 0) return null;
  const minutes = state.sessionMinutes;
  if (typeof minutes !== "number" || !Number.isFinite(minutes)) return null;
  if (!isOrdinaryWeek(state)) return null;
  const update = supportingSetsForLevel(
    state.workouts,
    toExperience(from),
    toExperience(to),
    minutes,
    state.settings?.loadUnit ?? "kg"
  );
  return update ? { ...update, minutes } : null;
}

/** What a save with the update did to the supporting lifts against the
 *  same save without it: how many gained sets, and the sets most went to.
 *  The editor says these numbers, so they are the save's own, not a
 *  preview's guess. Null when nothing gained a set. */
export function raisedSupportingSets(
  kept: ProgramState["workouts"],
  updated: ProgramState["workouts"],
  minutes: number
): LevelSetsOffer | null {
  let raised = 0;
  const counts = new Map<number, number>();
  updated.forEach((day, d) =>
    day.exercises.forEach((ex, e) => {
      const before = kept[d]?.exercises[e];
      if (!before || ex.isAccessory !== true || ex.sets <= before.sets) return;
      raised += 1;
      counts.set(ex.sets, (counts.get(ex.sets) ?? 0) + 1);
    })
  );
  if (raised === 0) return null;
  const sets = [...counts.entries()].sort(
    (a, b) => b[1] - a[1] || b[0] - a[0]
  )[0][0];
  return { raised, sets, minutes };
}
