/**
 * A day done in Train's weeks: its circle filled in the sport that was
 * done, half and half for a day of both, under a white tick (§14ay). The
 * week you are in and a past one draw it the same.
 *
 * The `-fill` steps are the ones white reads on at 4.5:1 in both themes.
 */
export function doneDayFill(done: { lift: boolean; run: boolean }): string {
  if (done.lift && done.run)
    return "bg-[linear-gradient(90deg,hsl(var(--lifting-fill))_50%,hsl(var(--running-fill))_50%)] text-white";
  return done.run ? "bg-running-fill text-white" : "bg-lifting-fill text-white";
}
