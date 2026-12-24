import type { PlanKey, SiteSession } from "@/website/data/types";

/** How far each race is, in kilometres, for a line drawn to scale. */
export const RACE_KM: Readonly<Record<PlanKey, number>> = {
  "5k": 5,
  "10k": 10,
  half: 21.0975,
  marathon: 42.195,
};

/** What a kind of run asks for, in a line: the app's own descriptions
 *  (`src/lib/workoutTemplates.ts`) said for someone new to the names. The
 *  first that fits a session's name is its line. */
const RUNS: readonly [RegExp, string][] = [
  [/^Fartlek/, "Faster minutes by feel, with an easy minute between them."],
  [/hills/i, "Strong up the hill, then a walk or a jog back down."],
  [
    /time trial/,
    "As hard as can be held evenly. The result can set new paces.",
  ],
  [/^Tempo/, "Comfortably hard, without a break."],
  [/^Cruise/, "Tempo pace in blocks, with a short easy jog between them."],
  [/^Progression/, "Easy to begin with, comfortably hard to finish."],
  [/^Sharpener/, "Two steady blocks, with two easy minutes between them."],
  [/^\d+ ×/, "Repeats at one pace, with a rest after each."],
  [/^Medium-long/, "Easy pace, and the longest run of the midweek."],
  [/strides/, "Easy, with a few short, quick strides near the end."],
  [/^Easy/, "Slow enough to hold a conversation."],
  [/with marathon pace/, "Easy first, with marathon pace in the second half."],
  [/^Long/, "Easy all the way. Time on your feet is the point."],
];

export function aboutSession(session: SiteSession): string {
  if (session.kind === "race") return "What the app predicts for this runner.";
  if (session.kind === "lift")
    return `${String(session.sets ?? 0)} sets, beside the running.`;
  return RUNS.find(([name]) => name.test(session.name))?.[1] ?? "";
}

/** A cell's name on two lines, where a phone gives it 44 px: "3 ×" over
 *  "2K", "Long" over "10". */
export function inTwo(short: string): [string, string] {
  const at = short.includes("×") ? short.indexOf("×") + 1 : short.indexOf(" ");
  return at <= 0
    ? [short, ""]
    : [short.slice(0, at).trim(), short.slice(at).trim()];
}
