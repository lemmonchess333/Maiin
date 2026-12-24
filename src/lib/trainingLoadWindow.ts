import { addLocalDays, localDateString, parseLocalDate } from "./dateHelpers";

/**
 * The days of sessions the training-load model reads (`hybridTrainingLoad`):
 * twice fitness's 42-day time constant, so the oldest day still in it
 * weighs about an eighth. A caller hands the model every session in this
 * window, never a shorter range's (History's range pill), or the same
 * training reads a different form. Its own module so History can read the
 * window without loading the model, which its load card does lazily.
 */
export const TRAINING_LOAD_DAYS = 84;

/** The least training the model reads a fitness from: this many active days
 *  in its six-week base, the first of them this long ago. */
export const LOAD_BASE_DAYS = 42;
export const LOAD_MIN_ACTIVE_DAYS = 5;
export const LOAD_MIN_SPAN_DAYS = 14;

/** Whether there is enough training for Fitness and form to draw, from the
 *  sessions' days alone: Progress folds that card away, and a row that
 *  opened nothing would be a dead end. */
export function hasTrainingLoad(
  days: readonly string[],
  todayKey: string
): boolean {
  const today = parseLocalDate(todayKey);
  const since = (n: number) => localDateString(addLocalDays(today, -(n - 1)));
  const read = days.filter(
    (d) => d >= since(TRAINING_LOAD_DAYS) && d <= todayKey
  );
  const active = new Set(read.filter((d) => d >= since(LOAD_BASE_DAYS)));
  return (
    active.size >= LOAD_MIN_ACTIVE_DAYS &&
    read.some((d) => d <= since(LOAD_MIN_SPAN_DAYS))
  );
}
