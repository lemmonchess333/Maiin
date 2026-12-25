import type { FreeProGroup } from "@/website/parts/FreePro";
import { shows } from "@/website/claims";
import { AI_READS_A_DAY } from "@/website/copy";

const both = (what: string, is = "Yes") => ({ what, free: is, pro: is });

/** Free and Pro, a line at a time. What only a phone can prove is listed
 *  once it has been (`claims.ts`). */
export const LINES: readonly FreeProGroup[] = [
  {
    name: "Food",
    rows: [
      {
        what: "Logging a meal",
        free: "Type, search or scan",
        pro: `Also photos, labels and longer descriptions, ${String(AI_READS_A_DAY)} a day`,
      },
      {
        what: "Calorie target",
        free: "Set from your details",
        pro: "Resets each week",
      },
      {
        what: "Macros",
        free: "The same most days",
        pro: "Shift with your training",
      },
    ],
  },
  {
    name: "Running",
    rows: [
      both("5K and 10K plans", "To race day"),
      {
        what: "Half, marathon and ultra plans",
        free: "Week 1",
        pro: "To race day",
      },
      both("GPS runs and splits"),
      both("Paces that follow your fitness"),
      ...(shows("voices") ? [both("A coach’s voice on your run")] : []),
      ...(shows("ghost") ? [both("Your last run as a ghost")] : []),
      ...(shows("flight") ? [both("Your run flown over the map")] : []),
      ...(shows("healthRuns") ? [both("Runs from Apple Health")] : []),
    ],
  },
  {
    name: "Lifting",
    rows: [
      both("Plan, log and next weights"),
      both("Muscle map, warm-ups and plates"),
    ],
  },
  {
    name: "Progress",
    rows: [
      both("Every session you’ve logged"),
      { what: "Charts", free: "Last 3 months", pro: "All time" },
      {
        what: "Weekly score",
        free: "This week",
        pro: "12 weeks, and what moved it",
      },
      {
        what: "Readiness",
        free: "From your training",
        pro: "Also sleep and heart rate",
      },
    ],
  },
  {
    name: "Everything else",
    rows: [
      both("Circles, meet-ups and challenges"),
      both("Import and export"),
      both("Adverts", "None"),
    ],
  },
];
