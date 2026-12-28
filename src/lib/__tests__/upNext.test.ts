import { describe, expect, it } from "vitest";
import type { WeekLayout } from "@/lib/layOutWeek";
import { upNext } from "@/lib/upNext";

const lift = (index: number, state: string, plan = true) => ({
  sport: "lift",
  plan,
  state,
  index,
  workout: {
    dayName: `Pull ${index}`,
    dayType: "pull",
    exercises: [{ name: "Lat Pulldown", exerciseId: "lat-pulldown", sets: 3 }],
  },
});
const run = (state: string) => ({
  sport: "run",
  plan: true,
  state,
  runDay: { id: "rd1", templateId: "easy_30", type: "easy", completed: false },
});
const week = (...days: unknown[][]) =>
  ({
    days: days.map((sessions, i) => ({
      date: `2027-01-0${4 + i}`,
      sessions,
    })),
  }) as unknown as WeekLayout;
const next = (layout: WeekLayout, count?: number) =>
  upNext({ week: layout, profile: null, programState: null, count });

describe("upNext", () => {
  it("lists the next two to do, in the week's order", () => {
    const list = next(
      week(
        [lift(0, "done")],
        [run("planned")],
        [lift(1, "planned")],
        [lift(2, "planned")]
      )
    );
    expect(list.map((s) => [s.day, s.sport])).toEqual([
      ["2027-01-05", "run"],
      ["2027-01-06", "lift"],
    ]);
    for (const session of list) {
      expect(session.title).toBeTruthy();
      expect(session.dose).toBeTruthy();
      expect(session.art).toBeTruthy();
      expect(session.photo).toBeTruthy();
    }
  });

  it("starts with a session today, one under way included", () => {
    expect(next(week([lift(0, "in-progress"), run("today")]))).toHaveLength(2);
  });

  it("leaves out what is done, missed or was never the plan's", () => {
    expect(
      next(
        week([lift(0, "done")], [lift(1, "missed")], [lift(2, "today", false)])
      )
    ).toEqual([]);
  });
});
