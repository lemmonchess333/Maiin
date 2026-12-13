import { generatedDayPinnedName } from "./liftDayLabel";

/** The name saved for a programme/routine workout, shared by its calendar,
 *  history and detail surfaces. Generated programme notes store
 *  `<Type> — <Focus> — Programme Week N`; reading the first two segments
 *  preserves its pinned A/B/C identity ("Full Body A", "Full Body B")
 *  instead of collapsing every row to "Full Body". Legacy/freeform entries
 *  may have no notes. */
export function workoutTitle(workout: { notes?: string }): string {
  const parts = workout.notes?.split(" — ");
  if (!parts || parts.length === 0) return "Workout";
  if (parts.length >= 2) {
    const pinned = generatedDayPinnedName(
      `${parts[0].trim()} — ${parts[1].trim()}`
    );
    if (pinned) return pinned;
  }
  return parts[0]?.trim() || "Workout";
}

/**
 * A typed name as a saved workout's notes line keeps it whole: an em dash
 * beside a space becomes an en dash, so `workoutTitle`, which reads up to
 * the first " — ", never cuts inside the name. A phone's keyboard makes a
 * typed "--" an em dash, and two in a row ("Legs — — heavy") share the
 * space between them, so each dash is matched on its own side.
 */
export function keepTitleWhole(name: string): string {
  return name.replace(/ —|— /g, (dash) => dash.replace("—", "–"));
}
