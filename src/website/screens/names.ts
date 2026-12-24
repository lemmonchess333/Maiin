/** The app's screens on the site, each a file here of the same name, in the
 *  order `e2e/screenshots/website.capture.spec.ts` takes them. */
export const SCREEN_NAMES = [
  "home-today",
  "train-week",
  "set-log",
  "muscle-map",
  "food-day",
  "run-detail",
  "race-day",
  "circle",
  "challenge",
  "league",
  "import-count",
] as const;

export type ScreenName = (typeof SCREEN_NAMES)[number];

/** Twice an iPhone 16's 393 x 852 points. */
export const SCREEN_WIDTH = 786;
export const SCREEN_HEIGHT = 1704;
