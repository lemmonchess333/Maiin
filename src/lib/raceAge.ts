/**
 * How long ago a typed race was run (C2, 23 December 2026), asked at setup
 * and in Settings beside its time. A race from last spring was read as
 * today's fitness, and every easy run and tempo was set from it.
 *
 * Inside three months a race sets the training paces, as it did. An older one
 * still sets goals and predictions, and the training paces wait for a newer
 * run: the plan's words for effort, and the 3 km trial of its second week, as
 * for someone with no race to give. Three months is a Tropos heuristic, the
 * same as the 90 days of runs the app reads a benchmark from.
 */
export const RACE_AGES = [
  "last_3_months",
  "3_to_12_months",
  "longer_ago",
] as const;
export type RaceAge = (typeof RACE_AGES)[number];

export const RACE_AGE_OPTIONS: readonly { value: RaceAge; label: string }[] = [
  { value: "last_3_months", label: "Last 3 months" },
  { value: "3_to_12_months", label: "3–12 months ago" },
  { value: "longer_ago", label: "Longer ago" },
];

/** Whether a race this long ago leaves the training paces to a newer run. */
export function raceIsOld(age: RaceAge): boolean {
  return age !== "last_3_months";
}

/** What sets the paces instead of an old race: the plan's first trial, in
 *  the week it holds it, else the next effort the app reads one from. */
export function oldRacePacesLine(trialWeek: number | null): string {
  return trialWeek === null
    ? "We’ll set your paces from your next race, time trial or tempo."
    : `We’ll set your paces from a 3 km trial in week ${trialWeek}.`;
}
