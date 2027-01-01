/**
 * Goal Space schema contract (GOALS-CORE-01, slice 1) — pins.
 *
 * The privacy fence is the load-bearing part: raw calories, macros,
 * bodyweight, photos, GPS and food data must be REJECTED by
 * checkEventPayload before any write is attempted. Plus: the exact
 * four-kind allowlist, the 8-member cap, launch templates excluding
 * body_composition (private-first), and boundary parse guards.
 */
import { describe, it, expect } from "vitest";
import {
  DAY_SESSIONS_MAX,
  PLANNED_MAX,
  GOAL_SPACE_EVENT_KINDS,
  GOAL_SPACE_MAX_MEMBERS,
  GOAL_SPACE_TEXT_MAX,
  LAUNCH_TEMPLATES,
  checkEventPayload,
  parseGoalSpace,
  parseGoalSpaceEvent,
  parseGoalSpaceMember,
} from "../goalSpaceTypes";

describe("locked constants (GsPb1)", () => {
  it("event allowlist is exactly the four audited kinds", () => {
    expect([...GOAL_SPACE_EVENT_KINDS]).toEqual([
      "joined",
      "session_completed",
      "routine_shared",
      "cheered",
    ]);
  });

  it("circles cap at 8 members", () => {
    expect(GOAL_SPACE_MAX_MEMBERS).toBe(8);
  });

  it("launch templates exclude body_composition (private-first)", () => {
    expect(LAUNCH_TEMPLATES.map((t) => t.type)).toEqual([
      "strength_block",
      "race",
      "nutrition_consistency",
    ]);
  });

  /* The options the Start a circle sheet lists, in the house voice: a
     statement and its detail take a full stop or a comma, not a dash. */
  it("launch templates describe themselves without an em dash", () => {
    for (const t of LAUNCH_TEMPLATES) {
      expect(t.label, t.type).not.toContain("—");
      expect(t.description, t.type).not.toContain("—");
      expect(t.namePlaceholder, t.type).not.toContain("—");
    }
  });
});

describe("checkEventPayload — the privacy fence", () => {
  const valid = {
    id: "e1",
    uid: "u1",
    kind: "session_completed",
    text: "Done for the week",
    weekKey: null,
    createdAt: 1,
  };

  it("accepts a well-formed allowlisted event", () => {
    expect(checkEventPayload(valid).ok).toBe(true);
  });

  it("rejects a client's cheer, which only the server writes", () => {
    // One document a member a day: the circleWeek callable's, and the rules
    // refuse a client's the same way.
    expect(
      checkEventPayload({ ...valid, kind: "cheered", text: null }).ok
    ).toBe(false);
  });

  it("rejects every raw-health-data field by name", () => {
    for (const field of [
      "calories",
      "kcalTotal",
      "macros",
      "proteinG",
      "bodyweightKg",
      "weightKg",
      "photoUrl",
      "imageRef",
      "gpsTrace",
      "latStart",
      "routePolyline",
      "mealSummary",
      "foodItems",
    ]) {
      const res = checkEventPayload({ ...valid, [field]: 42 });
      expect(res.ok, `${field} must be rejected`).toBe(false);
    }
  });

  it("rejects ANY field outside the allowlist, even innocuous ones", () => {
    expect(checkEventPayload({ ...valid, mood: "great" }).ok).toBe(false);
  });

  it("rejects unknown kinds and over-long text", () => {
    expect(checkEventPayload({ ...valid, kind: "dm" }).ok).toBe(false);
    expect(
      checkEventPayload({
        ...valid,
        text: "x".repeat(GOAL_SPACE_TEXT_MAX + 1),
      }).ok
    ).toBe(false);
  });

  it("allows a null/absent text", () => {
    expect(checkEventPayload({ ...valid, text: null }).ok).toBe(true);
  });

  it("accepts a string weekKey on client-writable kinds (allowlisted field)", () => {
    // Pins the accept path for the weekKey field itself — the rules
    // allowlist it for client-created kinds, so a future fence
    // tightening that drops it must fail a test, not regress silently.
    expect(checkEventPayload({ ...valid, weekKey: "2026-07-12" }).ok).toBe(
      true
    );
  });
});

describe("parse guards", () => {
  const space = {
    id: "gs1",
    type: "strength_block",
    title: "8-week strength block",
    visibility: "invite_only",
    ownerId: "u1",
    memberCount: 2,
    maxMembers: 8,
    targetDate: null,
    active: true,
    createdAt: 1,
    // CIRCLE-TARGET-LIFECYCLE — additive; parse defaults it to null.
    endedAt: null,
  };

  it("round-trips a valid space and clamps maxMembers to the cap", () => {
    expect(parseGoalSpace(space)).toEqual(space);
    expect(parseGoalSpace({ ...space, maxMembers: 50 })?.maxMembers).toBe(8);
  });

  it("defaults endedAt to null when absent and reads a numeric endedAt", () => {
    const { endedAt: _omit, ...withoutEndedAt } = space;
    void _omit;
    expect(parseGoalSpace(withoutEndedAt)?.endedAt).toBeNull();
    expect(parseGoalSpace({ ...space, endedAt: 123 })?.endedAt).toBe(123);
  });

  it("rejects malformed spaces", () => {
    expect(parseGoalSpace(null)).toBeNull();
    expect(parseGoalSpace({ ...space, type: "book_club" })).toBeNull();
    expect(parseGoalSpace({ ...space, visibility: "public" })).toBeNull();
  });

  it("round-trips a valid event and bounds text on read", () => {
    const ev = {
      id: "e1",
      uid: "u1",
      kind: "session_completed",
      text: "First 100 kg squat",
      weekKey: null,
      createdAt: 1,
    };
    expect(parseGoalSpaceEvent(ev)).toEqual({ ...ev, supporterIds: [] });
    expect(
      parseGoalSpaceEvent({ ...ev, text: "x".repeat(500) })?.text
    ).toHaveLength(GOAL_SPACE_TEXT_MAX);
  });

  it("rejects events with unknown kinds, and the ones a Circle no longer has", () => {
    for (const kind of ["chat", "weekly_check_in", "milestone"])
      expect(
        parseGoalSpaceEvent({ id: "e", uid: "u", kind, createdAt: 1 }),
        kind
      ).toBeNull();
  });

  it("filters and bounds who cheered on read", () => {
    const base = {
      id: "cheer_u1_2027-01-01",
      uid: "u1",
      kind: "cheered",
      text: null,
      weekKey: null,
      createdAt: 1,
    };
    expect(
      parseGoalSpaceEvent({ ...base, supporterIds: ["a", 42, null, "b"] })
        ?.supporterIds
    ).toEqual(["a", "b"]);
    expect(
      parseGoalSpaceEvent({
        ...base,
        supporterIds: Array.from({ length: 100 }, (_, i) => `s${i}`),
      })?.supporterIds
    ).toHaveLength(16);
  });
});

describe("parseGoalSpaceMember", () => {
  const member = {
    uid: "u1",
    displayName: "Maya Chen",
    photoURL: null,
    role: "member",
    joinedAt: 1,
  };
  const week = {
    weekKey: "2026-12-28",
    lifts: [1, 0, 0, 0, 0, 0, 0],
    runs: [0, 1, 0, 0, 0, 0, 0],
    planned: 4,
  };

  it("reads a member's week and status, and shows their days until they say not to", () => {
    const status = { weekKey: "2026-12-28", value: "push", at: 5 };
    expect(
      parseGoalSpaceMember({
        ...member,
        week: { ...week, extra: 9 },
        status,
      })
    ).toEqual({ ...member, week, status, sharesWeek: true });
    expect(
      parseGoalSpaceMember({ ...member, sharesWeek: false }).sharesWeek
    ).toBe(false);
  });

  it("drops a malformed week or status and keeps the member", () => {
    for (const bad of [
      { week: { ...week, lifts: [1] } },
      { week: { ...week, runs: [0, 0, 0, 0, 0, 0, -1] } },
      { week: { ...week, runs: [0, 0, 0, 0, 0, 0, "2"] } },
      { week: { ...week, weekKey: "this week" } },
      { week: "busy" },
      { status: { weekKey: "2026-12-28", value: "injured", at: 1 } },
      { status: { weekKey: "2026-12-28", value: "push" } },
    ]) {
      const parsed = parseGoalSpaceMember({ ...member, ...bad });
      expect(parsed, JSON.stringify(bad)).toMatchObject(member);
      expect(parsed.week, JSON.stringify(bad)).toBeNull();
      expect(parsed.status, JSON.stringify(bad)).toBeNull();
    }
  });

  it("reads no more of a week than can be drawn", () => {
    const { week: read } = parseGoalSpaceMember({
      ...member,
      week: { ...week, lifts: [1e9, 0, 0, 0, 0, 0, 0], planned: 1e12 },
    });
    expect(read).toMatchObject({
      lifts: [DAY_SESSIONS_MAX, 0, 0, 0, 0, 0, 0],
      planned: PLANNED_MAX,
    });
  });

  it("reads a plan it cannot use as none planned", () => {
    for (const planned of [undefined, "4", -2, NaN])
      expect(
        parseGoalSpaceMember({ ...member, week: { ...week, planned } }).week
          ?.planned
      ).toBe(0);
  });
});
