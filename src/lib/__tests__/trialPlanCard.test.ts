import { describe, expect, it } from "vitest";
import {
  nextWeekOf,
  pickFirstWeek,
  thisWeekOf,
  type FirstWeekInput,
} from "@/lib/firstWeekPicture";
import { trialPlanCard } from "@/lib/trialPlanCard";
import { formatWeekday } from "@/utils/formatters";
import { parseLocalDate } from "@/lib/dateHelpers";
import {
  FREE_RUNNER,
  HYBRID,
  roll,
  setUpOn,
  weekdayKey,
} from "@/test/firstWeekPlans";

/** The card for a plan set up on `today` and read that day, as the trial
 *  offer reads it (`useFirstWeek`). */
function cardOn(input: FirstWeekInput) {
  const { week, which } = pickFirstWeek(
    thisWeekOf(input),
    nextWeekOf(input, roll)
  );
  return {
    which,
    card: trialPlanCard({
      week,
      which,
      today: input.today,
      profile: input.profile,
      programState: input.programState,
    }),
  };
}

describe("trialPlanCard", () => {
  it("counts a lifter's week and names the first lift, today on a Monday", () => {
    const input = setUpOn(weekdayKey(0));
    const { which, card } = cardOn(input);
    expect(which).toBe("this");
    // The plan's first day, as Train names it in its week.
    expect(card).toEqual({
      title: "3 lifts this week",
      first: "Full Body A first, today",
    });
  });

  it("counts lifts and runs together and names the week it draws", () => {
    const { card } = cardOn(setUpOn(weekdayKey(0), HYBRID));
    expect(card?.title).toBe("3 lifts and 3 runs this week");
  });

  it("says next week, and its first day by name, for a plan made too late in this one", () => {
    // Sunday: a lifter's Monday, Wednesday and Friday have all passed.
    const sunday = weekdayKey(6);
    const { which, card } = cardOn(setUpOn(sunday));
    expect(which).toBe("next");
    // Next week's first day is tomorrow, Monday.
    expect(card).toEqual({
      title: "3 lifts next week",
      first: "Full Body A first, tomorrow",
    });
  });

  it("names a day two or more ahead by its weekday", () => {
    // Saturday: nothing is left this week, and next week's first lift is
    // on Monday, two days on.
    const { which, card } = cardOn(setUpOn(weekdayKey(5)));
    expect(which).toBe("next");
    expect(card).toEqual({
      title: "3 lifts next week",
      first: `Full Body A first, on ${formatWeekday(parseLocalDate(weekdayKey(7)))}`,
    });
  });

  it("has no card for a person who runs freely and does not lift", () => {
    const { card } = cardOn(setUpOn(weekdayKey(0), FREE_RUNNER));
    expect(card).toBeNull();
  });

  it("has no card with no plan", () => {
    const bare = { today: weekdayKey(0), profile: null, programState: null };
    expect(cardOn(bare).card).toBeNull();
  });

  it("speaks of one lift in the singular: two days a week, set up on a Tuesday", () => {
    const { which, card } = cardOn(setUpOn(weekdayKey(1), { daysPerWeek: 2 }));
    expect(which).toBe("this");
    expect(card).toEqual({
      title: "1 lift this week",
      first: "Full Body A first, tomorrow",
    });
  });

  it("speaks of one run in the singular: runs and lifts, set up on a Saturday", () => {
    const { which, card } = cardOn(setUpOn(weekdayKey(5), HYBRID));
    expect(which).toBe("this");
    expect(card?.title).toBe("1 run this week");
    // Three and three run long on Sunday and rest on Saturday (H3).
    expect(card?.first).toMatch(/ first, tomorrow$/);
  });
});
