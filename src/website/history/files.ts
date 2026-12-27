/**
 * What Tropos reads from other apps' files, and what it writes: a copy of
 * the rows in `DataImportSection.tsx` and `DataExportSection.tsx`, held to
 * them by `history/__tests__`. Files, one at a time or several: Tropos is
 * not connected to any of these apps.
 */
export const IMPORTS = [
  {
    what: "Runs",
    apps: ["Strava", "Garmin", "Coros"],
    others: "Strava, Garmin, Coros or other apps",
    file: "GPX or TCX",
    note: "Several at once",
    row: "Import GPX or TCX runs",
  },
  {
    what: "Lifts",
    apps: ["Hevy", "Strong"],
    others: "Hevy or Strong",
    file: "CSV",
    note: "One file, every workout in it",
    row: "Import lifting CSV",
  },
  {
    what: "Weight",
    apps: ["Happy Scale", "Withings", "Renpho"],
    others: "Happy Scale, Withings or Renpho",
    file: "CSV",
    note: "One file, every weigh-in in it",
    row: "Import weight CSV",
  },
  {
    what: "Meals",
    apps: ["MyFitnessPal", "Cronometer", "Lose It!"],
    others: "MyFitnessPal, Cronometer or Lose It!",
    file: "CSV",
    note: "One file, every meal in it",
    row: "Import nutrition CSV",
  },
] as const;

export const APPS = IMPORTS.flatMap((one) => [...one.apps]);
export type OtherApp = (typeof APPS)[number];

export const EXPORTS = [
  { what: "Workouts", file: "csv", row: "Export workouts" },
  { what: "Runs", file: "csv", row: "Export runs" },
  { what: "Meals", file: "csv", row: "Export meals" },
  { what: "Weight", file: "csv", row: "Export bodyweight" },
  { what: "All of it", file: "json", row: "Export all data" },
] as const;
