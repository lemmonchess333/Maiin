import { describe, expect, it } from "vitest";
import {
  cheerId,
  cheerOffer,
  circleRecent,
  circleWeekView,
  RECENT_MAX,
  weeksAreBehind,
  withCheers,
  withoutCheers,
} from "../circleWeek";
import type {
  CircleStatus,
  CircleWeek,
  GoalSpaceEvent,
  GoalSpaceMember,
} from "../goalSpaceTypes";

/* A Wednesday, by name: nothing here reads the clock. */
const WEEK = "2026-12-28";
const TODAY = "2026-12-30";
const NONE = [0, 0, 0, 0, 0, 0, 0];

const week = (
  days: Partial<Pick<CircleWeek, "lifts" | "runs">>,
  planned = 4,
  weekKey = WEEK
): CircleWeek => ({ weekKey, lifts: NONE, runs: NONE, planned, ...days });
const member = (
  uid: string,
  displayName: string,
  extra: Partial<GoalSpaceMember> = {}
): GoalSpaceMember => ({
  uid,
  displayName,
  photoURL: null,
  role: "member",
  joinedAt: 1,
  sharesWeek: true,
  ...extra,
});
const said = (value: CircleStatus, weekKey = WEEK) => ({
  status: { weekKey, value, at: 10 },
});

const ME = member("me", "Alex Reed", {
  week: week({ lifts: [1, 0, 0, 0, 0, 0, 0] }),
});
const MAYA = member("maya", "Maya Chen", {
  week: week({ lifts: [1, 0, 1, 0, 0, 0, 0], runs: [0, 1, 0, 0, 0, 0, 0] }),
});
const SAM = member("sam", "Sam Ortiz", { week: week({}, 3) });

const view = (
  members: GoalSpaceMember[],
  extra: Partial<Parameters<typeof circleWeekView>[0]> = {}
) =>
  circleWeekView({
    members,
    events: [],
    viewerUid: "me",
    ownWeek: null,
    today: TODAY,
    ...extra,
  });
const rowOf = (v: ReturnType<typeof view>, uid: string) =>
  v.rows.find((r) => r.uid === uid)!;

describe("the Circle's figure and bar", () => {
  it("is everyone's sessions against everyone's plans, a cell a session in day order", () => {
    const v = view([MAYA, ME, SAM]);
    expect([v.done, v.planned]).toEqual([4, 11]);
    expect(v.bar).toEqual([
      "lift",
      "lift",
      "run",
      "lift",
      ...Array(7).fill("planned"),
    ]);
    expect(v.todayIndex).toBe(2);
  });

  it("counts a session over the plan as done and planned", () => {
    const keen = member("keen", "Keen", {
      week: week({ runs: [1, 1, 1, 0, 0, 0, 0] }, 2),
    });
    const v = view([keen, SAM]);
    expect([v.done, v.planned]).toEqual([3, 6]);
  });

  it("leaves out a hidden week, and one that is not this week's", () => {
    const hidden = { ...MAYA, sharesWeek: false };
    const old = member("old", "Old", {
      week: week({ runs: [1, 0, 0, 0, 0, 0, 0] }, 4, "2026-12-21"),
    });
    const v = view([ME, hidden, old]);
    expect([v.done, v.planned]).toEqual([1, 4]);
    expect(rowOf(v, "maya")).toMatchObject({
      days: Array(7).fill(null),
      note: "Days not shown",
      daysSpoken: "Days not shown",
      cheer: null,
    });
  });
});

describe("a member's row", () => {
  it("puts the viewer first and the rest as they joined", () => {
    expect(view([MAYA, SAM, ME]).rows.map((r) => r.name)).toEqual([
      "You",
      "Maya Chen",
      "Sam Ortiz",
    ]);
  });

  it("marks the days and says them", () => {
    const row = rowOf(view([ME, MAYA]), "maya");
    expect(row.days).toEqual(["lift", "run", "lift", null, null, null, null]);
    expect(row.daysSpoken).toBe("Lifted Monday, ran Tuesday, lifted Wednesday");
    expect(rowOf(view([ME, SAM]), "sam").daysSpoken).toBe(
      "No sessions yet this week"
    );
  });

  it("says one thing: an ask, then today, then how the week is going, then the count", () => {
    const note = (m: GoalSpaceMember) => rowOf(view([ME, m]), m.uid).note;
    expect(note({ ...MAYA, ...said("push") })).toBe("Wants a push");
    expect(note({ ...MAYA, ...said("easy") })).toBe("Lifted today");
    expect(note({ ...SAM, ...said("easy") })).toBe("Easy week");
    expect(note({ ...SAM, ...said("on_track") })).toBe("On track");
    expect(note(SAM)).toBe("3 planned");
    expect(
      note({ ...SAM, week: week({ runs: [1, 0, 0, 0, 0, 0, 0] }, 3) })
    ).toBe("1 of 3 done");
    expect(
      note({ ...SAM, week: week({ runs: [1, 0, 0, 0, 0, 0, 0] }, 0) })
    ).toBe("1 done");
    expect(note({ ...SAM, week: null })).toBe("");
    expect(
      note({
        ...SAM,
        week: week({
          lifts: [0, 0, 1, 0, 0, 0, 0],
          runs: [0, 0, 1, 0, 0, 0, 0],
        }),
      })
    ).toBe("Trained today");
  });

  it("forgets what someone said of last week", () => {
    const row = rowOf(
      view([ME, { ...SAM, ...said("push", "2026-12-21") }]),
      "sam"
    );
    expect(row).toMatchObject({ note: "3 planned", asks: false, cheer: null });
  });

  it("shows the viewer's own count over the server's, and the server's until it is counted", () => {
    const ownWeek = week({ lifts: [1, 0, 1, 0, 0, 0, 0] });
    expect(rowOf(view([ME], { ownWeek }), "me").note).toBe("Lifted today");
    expect(rowOf(view([ME]), "me").note).toBe("1 of 4 done");
  });
});

describe("cheers", () => {
  const cheered = (uid: string, by: string[], day = TODAY): GoalSpaceEvent => ({
    id: cheerId(uid, day),
    uid,
    kind: "cheered",
    text: null,
    weekKey: null,
    supporterIds: by,
    createdAt: 1,
  });

  it("are for someone who trained today or asked, once a day, and never yourself", () => {
    const asking = { ...SAM, ...said("push") };
    const ownWeek = week({ lifts: [0, 0, 1, 0, 0, 0, 0] });
    expect(view([ME, MAYA, asking], { ownWeek }).cheerable).toEqual([
      "maya",
      "sam",
    ]);
    const v = view([ME, MAYA, asking], {
      events: [
        cheered("maya", ["me"]),
        // Someone else's, and yesterday's, leave the cheer to give.
        cheered("sam", ["maya"]),
        cheered("sam", ["me"], "2026-12-29"),
      ],
    });
    expect(v.cheerable).toEqual(["sam"]);
    expect(rowOf(v, "maya").cheer).toBe("sent");
    expect(v.allCheered).toBe(false);
  });

  it("are all given once nobody is left", () => {
    expect(
      view([ME, MAYA, SAM], { events: [cheered("maya", ["me"])] }).allCheered
    ).toBe(true);
    expect(view([ME, SAM]).allCheered).toBe(false);
  });

  it("show on the phone at once, and come back off when the server refuses them", () => {
    const before = [cheered("maya", ["sam"])];
    const after = withCheers(before, ["maya", "sam"], "me", TODAY, 50);
    expect(after.map((e) => [e.uid, e.supporterIds])).toEqual([
      ["maya", ["sam", "me"]],
      ["sam", ["me"]],
    ]);
    expect(view([ME, MAYA], { events: after }).cheerable).toEqual([]);
    const back = withoutCheers(after, ["maya", "sam"], "me", TODAY);
    expect(back.map((e) => [e.uid, e.supporterIds])).toEqual([
      ["maya", ["sam"]],
    ]);
    // Sent twice, still one of the viewer's.
    expect(
      withCheers(after, ["maya"], "me", TODAY, 60)[0].supporterIds
    ).toEqual(["sam", "me"]);
  });
});

describe("the row's line on Together", () => {
  it("says who trained today, before who asked", () => {
    const asking = { ...SAM, ...said("push") };
    expect(view([ME, MAYA, asking]).headline).toBe("Maya lifted today");
    expect(view([ME, asking]).headline).toBe("Sam wants a push");
    expect(
      view([ME, asking, { ...asking, uid: "b", displayName: "Bo" }]).headline
    ).toBe("2 want a push");
    expect(view([ME, MAYA, { ...MAYA, uid: "b" }]).headline).toBe(
      "2 trained today"
    );
    expect(view([ME, SAM]).headline).toBeNull();
  });
});

describe("what a finish screen offers", () => {
  const offer = (...others: GoalSpaceMember[]) =>
    cheerOffer(view([ME, ...others]));
  const asking = { ...SAM, ...said("push") };

  it("is someone who asked, before anyone who trained", () => {
    expect(offer(MAYA, asking)).toEqual({
      line: "Sam wants a push this week.",
      button: "Cheer Sam",
      to: ["sam"],
    });
    expect(offer(MAYA)).toEqual({
      line: "Maya lifted today.",
      button: "Cheer Maya",
      to: ["maya"],
    });
  });

  it("is everyone there is of one kind, and nothing with nobody", () => {
    expect(offer(MAYA, { ...MAYA, uid: "b" })).toEqual({
      line: "2 of your circle trained today.",
      button: "Cheer them on",
      to: ["maya", "b"],
    });
    expect(offer(asking, { ...asking, uid: "b" })?.line).toBe(
      "2 of your circle want a push this week."
    );
    expect(offer(SAM)).toBeNull();
  });
});

describe("weeksAreBehind", () => {
  it("is someone with last week's count or none, unless their days are off", () => {
    const old = { ...SAM, week: week({}, 3, "2026-12-21") };
    expect(weeksAreBehind([ME, MAYA], TODAY)).toBe(false);
    expect(weeksAreBehind([ME, old], TODAY)).toBe(true);
    expect(weeksAreBehind([ME, { ...SAM, week: null }], TODAY)).toBe(true);
    expect(
      weeksAreBehind([ME, { ...SAM, week: null, sharesWeek: false }], TODAY)
    ).toBe(false);
    // Someone whose Monday has already come is ahead, not behind.
    expect(
      weeksAreBehind([ME, { ...SAM, week: week({}, 3, "2027-01-04") }], TODAY)
    ).toBe(false);
  });
});

describe("Recent", () => {
  const event = (
    over: Partial<GoalSpaceEvent> & Pick<GoalSpaceEvent, "id" | "kind">
  ): GoalSpaceEvent => ({
    uid: "maya",
    text: null,
    weekKey: null,
    supporterIds: [],
    createdAt: 1,
    ...over,
  });
  const recent = (events: GoalSpaceEvent[], members = [ME, MAYA, SAM]) =>
    circleRecent({ members, events, viewerUid: "me", today: TODAY }).map(
      ({ name, did }) => `${name} ${did}`
    );

  it("says who did what, newest first", () => {
    expect(
      recent([
        event({ id: "1", kind: "joined", createdAt: 1 }),
        event({
          id: "2",
          kind: "session_completed",
          text: "Long run done",
          createdAt: 2,
        }),
        event({
          id: "3",
          kind: "cheered",
          uid: "me",
          supporterIds: ["sam", "maya"],
          createdAt: 3,
        }),
        event({
          id: "4",
          kind: "cheered",
          uid: "sam",
          supporterIds: ["me"],
          createdAt: 4,
        }),
      ])
    ).toEqual([
      "You cheered Sam on",
      "Maya Chen and 1 other cheered you on",
      "Maya Chen completed a session: “Long run done”",
      "Maya Chen joined the circle",
    ]);
  });

  it("puts a push asked for this week among them, and not last week's", () => {
    expect(recent([], [ME, { ...SAM, ...said("push") }])).toEqual([
      "Sam Ortiz wants a push this week",
    ]);
    expect(recent([], [{ ...ME, ...said("push") }])).toEqual([
      "You asked for a push this week",
    ]);
    expect(recent([], [ME, { ...SAM, ...said("push", "2026-12-21") }])).toEqual(
      []
    );
  });

  it("leaves out a cheer from or to someone not shown", () => {
    const cheer = event({
      id: "3",
      kind: "cheered",
      uid: "sam",
      supporterIds: ["maya"],
    });
    expect(recent([cheer], [ME, SAM])).toEqual([]);
    expect(recent([cheer], [ME, MAYA])).toEqual([]);
  });

  it("stops at eight", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      event({ id: String(i), kind: "session_completed", createdAt: i })
    );
    expect(recent(many)).toHaveLength(RECENT_MAX);
  });
});
