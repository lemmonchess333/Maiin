// Written by `npm run website:plans` from the app's own planner. Do not edit.

/** Counts and limits read from the code: drawn exercises (say “over {drawnOver}”), people in a Circle, the oldest iOS, the longest a marathon plan’s long run lasts, the days after a race with nothing heavy for the legs. */
export const FACTS = {
  drawnExercises: 152,
  drawnOver: 150,
  circleMembers: 8,
  iosVersion: "15.4",
  marathonLongRunMinutes: 180,
  legFreeDays: { half: 2, marathon: 5 },
} as const;
