/** The example week shared by the app captures, planner and sport pages. */
import type { DayKey, PlanKey, SiteSession } from "@/website/data/types";
import type { SitePageKey } from "@/website/sitePages";
import { WEEK6 } from "@/website/data/week";

export * from "@/website/data/week";

export function sessionOn(key: DayKey): SiteSession {
  const day = WEEK6.days.find((d) => d.key === key);
  if (!day) throw new Error(`The told week has no ${key}.`);
  return day.sessions[0];
}

/** Each race plan's own page. */
export const PLAN_PAGE: Readonly<Record<PlanKey, SitePageKey>> = {
  "5k": "plan5k",
  "10k": "plan10k",
  half: "planHalf",
  marathon: "planMarathon",
};

const WORDS = [
  "no",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];
/** "three", or "12" past ten. */
export const inWords = (n: number): string => WORDS[n] ?? String(n);

export const capital = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);

/** A race inside a sentence: "a 10K plan", "a half marathon plan". */
export const raceIn = (race: string): string =>
  /\d/.test(race) ? race : race.toLowerCase();

/** "12, 12 and 12", "Chest, lats and quads" */
export function listed(items: readonly (string | number)[]): string {
  return items.length < 2
    ? String(items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${String(items[items.length - 1])}`;
}
