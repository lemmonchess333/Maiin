import { describe, expect, it } from "vitest";
import { addLocalDays } from "@/lib/dateHelpers";
import { nextReminderLine } from "@/lib/nextReminder";
import { formatWeekday } from "@/utils/formatters";

const now = new Date(2026, 9, 14, 13, 0);
const at = (days: number, hour: number, minute = 0) => {
  const d = addLocalDays(now, days);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
};
const pending = (id: number, scheduleAt: string | null) => ({
  id,
  title: "",
  body: "",
  scheduleAt,
});

describe("nextReminderLine", () => {
  it("is the soonest reminder the phone holds, by name and time", () => {
    expect(
      nextReminderLine(
        [
          pending(3001, at(0, 20)),
          pending(1003, at(0, 18, 30)),
          pending(1001, at(1, 8)),
        ],
        now
      )
    ).toBe("Next: dinner at 18:30");
  });

  it("says the day when it is not today", () => {
    expect(nextReminderLine([pending(1001, at(1, 8))], now)).toBe(
      "Next: breakfast tomorrow at 08:00"
    );
    expect(nextReminderLine([pending(2005, at(3, 7, 30))], now)).toBe(
      `Next: your workout ${formatWeekday(addLocalDays(now, 3))} at 07:30`
    );
  });

  it("leaves out what is not a reminder, is past or has no time", () => {
    expect(
      nextReminderLine(
        [
          pending(9999, at(0, 14)),
          pending(1002, at(0, 12, 30)),
          pending(1003, null),
        ],
        now
      )
    ).toBeNull();
    expect(nextReminderLine([], now)).toBeNull();
  });
});
