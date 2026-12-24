/**
 * What the site may say about features only an iPhone can prove. A flag here
 * turns true in the same pull request that ticks its rows in
 * `docs/qa/pre-launch-backlog.md`, never before: `claims.test.ts` reads the
 * rows and fails on a flag that is ahead of them. While a flag is false its
 * section shows the fallback the design names for it, which is true today.
 */
export const PROVEN = {
  /** A finished run flown over the map in 3D, and its video. */
  flight: false,
  /** The last run on the same route, beside you as you run. */
  ghost: false,
  /** Lottie and Adam calling a run on a locked iPhone. */
  voices: false,
  /** Runs read from Apple Health. */
  healthRuns: false,
} as const satisfies Record<string, boolean>;

export type PhoneClaim = keyof typeof PROVEN;

/** The heading each claim's rows stand under in the backlog, or null where
 *  the backlog has no rows for it yet. Write the rows first: with none, the
 *  flag cannot be turned on. */
export const BACKLOG_HEADING: Record<PhoneClaim, string | null> = {
  flight: null,
  ghost: null,
  voices: "The recorded coaches (23 December 2026)",
  healthRuns:
    "Before Watch runs and Health export reach anyone (review, 2026-11-10)",
};

/** A build made for the owner to look at, with every section drawn:
 *  `VITE_SITE_SHOW_ALL=on`. The workflow that publishes the site never sets
 *  it (`claims.test.ts`). */
const SHOW_ALL = import.meta.env.VITE_SITE_SHOW_ALL === "on";

/** Whether a section may show this claim, or its fallback. */
export function shows(claim: PhoneClaim): boolean {
  return PROVEN[claim] || SHOW_ALL;
}
