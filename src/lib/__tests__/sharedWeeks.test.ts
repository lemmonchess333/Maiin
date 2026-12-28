import { describe, expect, it } from "vitest";
import { activityToFeedItem } from "../activityFeedItem";
import {
  addLocalDays,
  localDateString,
  startOfLocalWeek,
} from "../dateHelpers";
import {
  SHARED_WEEKS,
  sharedWeekLabel,
  sharedWeeks,
  sharedWeeksFrom,
} from "../sharedWeeks";

/* A Wednesday at noon, in the reader's own zone. */
const NOW = new Date(2026, 11, 9, 12, 0, 0);
const MONDAY = startOfLocalWeek(NOW);
const at = (day: number, hour = 8) => {
  const d = addLocalDays(MONDAY, day);
  d.setHours(hour);
  return d.getTime();
};
const post = (
  id: string,
  createdAt: unknown,
  fields: Record<string, unknown> = {}
) =>
  activityToFeedItem(id, { authorId: "a", type: "run", createdAt, ...fields });
const lift = (id: string, createdAt: unknown, totalVolume = 5000) =>
  post(id, createdAt, { type: "workout", totalVolume, workoutName: "Push A" });

const last = (weeks: ReturnType<typeof sharedWeeks>) => weeks[weeks.length - 1];

describe("sharedWeeks", () => {
  it("is twelve weeks of Mondays, ending with this one", () => {
    const weeks = sharedWeeks([], NOW);
    expect(weeks).toHaveLength(SHARED_WEEKS);
    expect(weeks[0].key).toBe(localDateString(sharedWeeksFrom(NOW)));
    expect(last(weeks).key).toBe(localDateString(MONDAY));
    expect(last(weeks).days.map((d) => d.inFuture)).toEqual([
      false,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);
  });

  it("starts a week at local Monday midnight, not a moment before", () => {
    const weeks = sharedWeeks(
      [
        post("in", MONDAY.getTime(), { distance: 5000 }),
        post("out", MONDAY.getTime() - 1, { distance: 9000 }),
      ],
      NOW
    );
    expect(last(weeks).distanceM).toBe(5000);
    expect(weeks[SHARED_WEEKS - 2].distanceM).toBe(9000);
  });

  it("marks a day by what it held: a run, a lift, or both", () => {
    const days = last(
      sharedWeeks(
        [
          post("r", at(0), { distance: 7000 }),
          lift("w", at(0, 18)),
          post("r2", at(1), { distance: 5000 }),
          lift("w2", at(2)),
        ],
        NOW
      )
    ).days;
    expect(days.map((d) => d.kind)).toEqual([
      "both",
      "run",
      "lift",
      null,
      null,
      null,
      null,
    ]);
  });

  it("counts a brick once, towards both its distance and its volume", () => {
    const week = last(
      sharedWeeks(
        [
          post("b", at(1), {
            type: "workout",
            distance: 5030,
            totalVolume: 1240,
          }),
        ],
        NOW
      )
    );
    expect(week.sessions).toHaveLength(1);
    expect(week.days[1].kind).toBe("both");
    expect(week).toMatchObject({ distanceM: 5030, volumeKg: 1240 });
  });

  it("a session with neither figure is still a session", () => {
    const week = last(sharedWeeks([post("bare", at(0))], NOW));
    expect(week.sessions).toHaveLength(1);
    expect(week).toMatchObject({ distanceM: 0, volumeKg: 0 });
    expect(week.days[0].kind).toBe("run");
  });

  it("lists a week's sessions newest first, each by its post", () => {
    const week = last(
      sharedWeeks(
        [
          lift("mon", at(0)),
          post("tue-pm", at(1, 18)),
          post("tue-am", at(1, 7)),
        ],
        NOW
      )
    );
    expect(week.sessions.map((s) => s.postId)).toEqual([
      "tue-pm",
      "tue-am",
      "mon",
    ]);
    expect(week.sessions[2].title).toBe("Push A");
  });

  it("leaves out what is older than the first week, and what has no time", () => {
    const weeks = sharedWeeks(
      [
        post("old", sharedWeeksFrom(NOW).getTime() - 1),
        post("none", undefined),
        post("bad", "yesterday"),
      ],
      NOW
    );
    expect(weeks.flatMap((w) => w.sessions)).toEqual([]);
  });
});

describe("sharedWeekLabel", () => {
  it("names the month once, or both when the week crosses into the next", () => {
    const plain = (s: string) => s.replace(/\u00a0/g, " ");
    expect(plain(sharedWeekLabel("2026-12-21"))).toBe("21–27 December");
    expect(plain(sharedWeekLabel("2026-11-30"))).toBe("30 Nov – 6 Dec");
  });
});
