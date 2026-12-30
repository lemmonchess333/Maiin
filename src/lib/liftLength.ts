/**
 * How long a workout was, when it was left open after its last set.
 *
 * Finish measures to the moment it is tapped. A workout whose last sets
 * were never ticked waits for that tap: last set at 08:00, Finish at 19:00,
 * and it saved eleven hours, with their calories, on the post and in the
 * week's minutes. The finish screen now offers to end it at the last set
 * ticked, and leaves the choice with the person: the hour may have been
 * stretching, or sets done and not ticked.
 */

/** Left open this long after its last ticked set, a workout is asked about.
 *  Well past any rest between sets. */
const LEFT_OPEN_MINUTES = 30;

/**
 * The workout's length in minutes to its last ticked set, when `minutes`
 * (the clock at Finish) runs on long past it. Null when it does not, or no
 * set says when it was done.
 */
export function minutesToLastSet(
  setLogs: readonly (readonly { completed: boolean; doneAtS?: number }[])[],
  minutes: number
): number | null {
  const lastS = Math.max(
    ...setLogs
      .flat()
      .map((set) => (set.completed ? (set.doneAtS ?? -Infinity) : -Infinity))
  );
  if (!Number.isFinite(lastS)) return null;
  // A second at least, as a measured session has: the writer keeps 0 for
  // one without a clock and makes its length up from the sets.
  const toLastSet = Math.max(1, lastS) / 60;
  return minutes - toLastSet >= LEFT_OPEN_MINUTES ? toLastSet : null;
}
