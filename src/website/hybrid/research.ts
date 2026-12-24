/**
 * What the two reviews on the Lift and run page found, read from their own
 * abstracts and limits on 24 December 2026. Neither says that lifting
 * prevents a running injury, and the page does not either.
 */

/** Schumann and others, Sports Medicine 2022: 43 studies of lifting beside
 *  running or cycling, set against the same lifting on its own. Each is the
 *  pooled difference and its 95% range, in standard deviations. */
export const BOTH_OR_ONE = {
  studies: 43,
  rows: [
    {
      name: "Muscle size",
      found: "No difference found",
      at: -0.01,
      range: [-0.16, 0.18],
    },
    {
      name: "Maximum strength",
      found: "No difference found",
      at: -0.06,
      range: [-0.2, 0.09],
    },
    {
      name: "Explosive strength",
      found: "A little less",
      at: -0.28,
      range: [-0.48, -0.08],
    },
  ],
  source: {
    name: "Schumann and others, Sports Medicine, 2022",
    href: "https://doi.org/10.1007/s40279-021-01587-7",
  },
} as const;

/** Blagrove and others, Sports Medicine 2018: 24 studies of runners who
 *  added strength work, 20 of which measured running economy. */
export const RUNNERS_WHO_LIFT = {
  studies: 24,
  measured: 20,
  percent: [2, 8],
  source: {
    name: "Blagrove and others, Sports Medicine, 2018",
    href: "https://doi.org/10.1007/s40279-017-0835-7",
  },
} as const;
