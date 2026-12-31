/**
 * The day the key facts say the reminder comes is the day the server sends
 * it: `proKeyFacts.ts` counts it from the start of the trial, and
 * functions/lib/trialReminder.js from its end, in the person's time zone.
 */
import { createRequire } from "node:module";
import { addDays } from "date-fns";
import { describe, expect, it } from "vitest";
import { proKeyFacts } from "@/lib/proKeyFacts";
import { findPlan, PRO_PLANS, TRIAL_DAYS } from "@/lib/proPlans";
import { formatWeekdayDayMonth } from "@/utils/formatters";

const require = createRequire(import.meta.url);
const { reminderAtMs } = require("../../../functions/lib/trialReminder.js") as {
  reminderAtMs: (trial: {
    endsAtMs: number;
    startedAtMs: number;
    timeZone: string;
  }) => number;
};

describe("the reminder's day in the key facts", () => {
  it.each([
    ["an afternoon", new Date(2027, 0, 8, 14, 30)],
    [
      "just before midnight, the clocks going forward",
      new Date(2027, 2, 24, 23, 50),
    ],
    [
      "just after midnight, the clocks going back",
      new Date(2027, 9, 27, 0, 10),
    ],
  ])("is the server's for a trial started on %s", (_, now) => {
    const sentAt = reminderAtMs({
      startedAtMs: now.getTime(),
      endsAtMs: addDays(now, TRIAL_DAYS).getTime(),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    const { steps } = proKeyFacts({
      plan: findPlan(PRO_PLANS, "yearly"),
      platform: "ios",
      withTrial: true,
      now,
    });
    expect(steps.find((step) => step.kind === "reminder")?.when).toBe(
      formatWeekdayDayMonth(new Date(sentAt))
    );
  });
});
