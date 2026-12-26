/** Black this deep is the ground showing through: the drawings' own darkest
 *  kit, a rubber foot or a pad in shade, is lighter. */
const BLACK_MAX = 6;
/** The smallest gap worth clearing, in pixels of a drawing 480 px tall. */
const GAP_MIN = 60;
/** How far round a gap its soft edge reaches, and how bright a pixel there
 *  is whole again. */
const EDGE = 2;
const EDGE_MAX = 48;

/**
 * Clears, in place, the ground still showing between a limb and the bar.
 * `cutOut` tells ground from dark kit by how black a gap is on average, so
 * one with a lit edge stays: the barbell row's, between arm and thigh, was a
 * black wedge on the site's white card. The three lifts drawn at full size
 * have no kit this black, so here pure black in one piece is enough. Returns
 * how many pixels were ground.
 */
export function clearGaps(rgba: Uint8Array, w: number, h: number): number {
  const brightest = (i: number) =>
    Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  const open = new Uint8Array(w * h);
  for (let i = 0; i < open.length; i++)
    open[i] = rgba[i * 4 + 3] > 200 && brightest(i) <= BLACK_MAX ? 1 : 0;
  const least = GAP_MIN * (h / 480) ** 2;
  const gaps: number[] = [];
  for (let start = 0; start < open.length; start++) {
    if (!open[start]) continue;
    const piece = [start];
    open[start] = 0;
    const visit = (i: number) => {
      if (!open[i]) return;
      open[i] = 0;
      piece.push(i);
    };
    for (let at = 0; at < piece.length; at++) {
      const i = piece[at];
      if (i % w > 0) visit(i - 1);
      if (i % w < w - 1) visit(i + 1);
      if (i >= w) visit(i - w);
      if (i < open.length - w) visit(i + w);
    }
    if (piece.length >= least) for (const i of piece) gaps.push(i);
  }
  for (const gap of gaps)
    for (let dy = -EDGE; dy <= EDGE; dy++)
      for (let dx = -EDGE; dx <= EDGE; dx++) {
        const x = (gap % w) + dx;
        const y = Math.floor(gap / w) + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = y * w + x;
        const alpha = Math.round(
          ((brightest(i) - BLACK_MAX) * 255) / (EDGE_MAX - BLACK_MAX)
        );
        rgba[i * 4 + 3] = Math.min(rgba[i * 4 + 3], Math.max(0, alpha));
      }
  return gaps.length;
}
