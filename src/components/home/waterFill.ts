/**
 * The water tile's fill colour: light at its surface, deep at the bottom.
 *
 * The fill is drawn the tile's full height and slid down by `translateY`
 * so its rise runs on the compositor (WaterCard). Only its top
 * `fillPercent` shows, so the gradient is laid over that part alone: the
 * deep tint sits at the water's bottom, `fillPercent` down. Spread over the
 * whole element, the deep end sat below the tile and a quarter-full glass
 * showed only the faint top.
 *
 * The wave stands across the fill's top edge, `WAVE_FOOT_PX` above it and
 * as much below, in one flat tint. So the fill starts where the wave ends,
 * in the wave's own colour and strength: started at the top and paler, it
 * drew a straight line across the water under the wave. The two cross over
 * `WAVE_FADE_PX`: a hard join shows a hairline wherever the water's height
 * lands between two pixels.
 *
 * The strengths are custom properties (`WATER_STRENGTH`): water on the dark
 * card needs more of the same blue to look as full.
 */
export const WAVE_FOOT_PX = 12;
export const WAVE_FADE_PX = 4;

/** Goes on the element that carries the fill; the wave inside reads it. */
export const WATER_STRENGTH =
  "[--water-surface:0.3] [--water-deep:0.46] dark:[--water-surface:0.34] dark:[--water-deep:0.55]";

/** The wave, and the top of the fill. */
export const WATER_SURFACE = "rgba(58, 153, 186, var(--water-surface, 0.3))";
const WATER_DEEP = "rgba(30, 120, 155, var(--water-deep, 0.46))";

export function waterFillBackground(fillPercent: number): string {
  const depth = Math.min(100, Math.max(0, fillPercent));
  if (depth <= 0) return "transparent";
  return `linear-gradient(180deg, transparent ${WAVE_FOOT_PX - WAVE_FADE_PX}px, ${WATER_SURFACE} ${WAVE_FOOT_PX}px, ${WATER_DEEP} ${depth.toFixed(2)}%)`;
}
