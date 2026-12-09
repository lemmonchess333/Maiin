/**
 * The angle to draw an arrow at so it turns the short way to `target`.
 *
 * A bearing lives between 0 and 360, and a CSS rotation eases between
 * the two numbers it is given: from 358 to 3 it would sweep back through
 * 355 degrees, a near full turn the wrong way. This keeps counting from
 * the angle last drawn (`drawn`, which may be past 360 or below 0) and
 * adds the shorter turn, at most half a circle either way. With nothing
 * drawn yet it is the target itself. Given its own answer back it returns
 * it unchanged, so a component can hold it in state.
 */
export function nearestTurn(drawn: number | null, target: number): number {
  if (drawn == null) return target;
  const delta = ((((target - drawn) % 360) + 540) % 360) - 180;
  return drawn + delta;
}
