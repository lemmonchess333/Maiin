import type { SitePageKey } from "@/website/sitePages";

export type ToolKey = Extract<
  SitePageKey,
  "toolPace" | "toolMax" | "toolCalories" | "toolPlates"
>;

/** The four calculators, by the question each answers. */
export const TOOLS: readonly { key: ToolKey; name: string; line: string }[] = [
  {
    key: "toolPace",
    name: "Pace calculator",
    line: "Training paces, race times and splits",
  },
  {
    key: "toolMax",
    name: "One-rep max",
    line: "What one set says you could lift once",
  },
  {
    key: "toolCalories",
    name: "Calorie calculator",
    line: "A day’s calories, protein, carbs and fat",
  },
  {
    key: "toolPlates",
    name: "Plate calculator",
    line: "What goes on each side, and the warm-ups",
  },
];
