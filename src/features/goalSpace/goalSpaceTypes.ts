/**
 * Goal Spaces (GOALS-CORE-01, slice 1) — the durable schema contract.
 *
 * One internal concept — a **Goal Space** — behind every shared goal:
 * a race cohort, an 8-week strength block, a nutrition-consistency
 * reset. User-facing naming (GsPb1 lock): "Goals" for the individual
 * journey, "Circle" for the shared space. This file is the contract
 * the rules, callables and UI all build against; get it wrong and the
 * migration cost lands on every future domain.
 *
 * Locked constraints (plan-file row GsPb1 + the audit's privacy
 * contract):
 *   - invite-only, max 8 members; NO public discovery, NO DMs
 *   - membership is server-owned (callables) — a client can never
 *     forge counts, another member's status, or event payloads
 *   - events are a strict six-kind allowlist, summary-only: raw
 *     photos, calories, macros, bodyweight, GPS and food diary data
 *     NEVER enter a Goal Space document (assertSafeEventPayload is
 *     the programmatic fence)
 *   - `Journey` (private intent) stays SEPARATE from `GoalSpace`
 *     (shared object): a member can run a block alone and invite a
 *     partner later without a data migration
 *   - profile.crewId is NOT reused — it's a single-membership legacy
 *     constraint; Goal Space membership is its own collection
 *   - free at launch — no entitlement gate in the schema
 *
 * Storage boundary (audit-recommended):
 *   users/{uid}/journeys/{journeyId}   owner-only private intent
 *   goalSpaces/{spaceId}               safe shared metadata only
 *   goalSpaces/{spaceId}/members/{uid} server-managed membership
 *   goalSpaces/{spaceId}/events/{id}   allowlisted summary events
 */

export type GoalSpaceType =
  | "race"
  | "strength_block"
  | "body_composition"
  | "nutrition_consistency"
  | "hybrid";

export type GoalSpaceVisibility = "invite_only" | "private";

/** The COMPLETE event allowlist. Adding a kind is a reviewed schema
 *  change, not a payload tweak. */
export const GOAL_SPACE_EVENT_KINDS = [
  "joined",
  "session_completed",
  "routine_shared",
  "cheered",
] as const;

export type GoalSpaceEventKind = (typeof GOAL_SPACE_EVENT_KINDS)[number];

/** Event kinds ONLY the server writes. A day's cheers for one member are one
 *  document, which the circleWeek callable holds to one cheer a person a
 *  day; the fence and the rules refuse a client's. */
export const SERVER_ONLY_EVENT_KINDS: ReadonlySet<GoalSpaceEventKind> = new Set(
  ["cheered"]
);

/** What a member can say of their own week. The server's copy is
 *  CIRCLE_STATUSES in functions/lib/circleWeeks.js
 *  (circleWeek.cross.test.ts). */
export const CIRCLE_STATUSES = ["on_track", "push", "easy"] as const;

export type CircleStatus = (typeof CIRCLE_STATUSES)[number];

/** Parse bound on the people who cheered one member in one day. */
const CHEERERS_MAX = 16;

/** Locked: circles are 2–8 people. */
export const GOAL_SPACE_MAX_MEMBERS = 8;

/** Free-text bound for event notes and titles — short by design;
 *  a Circle is a support surface, not a chat room. */
export const GOAL_SPACE_TEXT_MAX = 200;

/** Launch templates (GsPb1): body_composition stays schema-only —
 *  private-first until a dedicated privacy review. */
export const LAUNCH_TEMPLATES: Array<{
  type: GoalSpaceType;
  label: string;
  description: string;
  /** What to suggest naming a circle of this kind. One suggestion per
   *  template, beside the label it belongs to: the create sheet offered
   *  "e.g. Autumn strength block" whichever template was chosen, so
   *  naming a race circle was prompted with a lifting block. */
  namePlaceholder: string;
}> = [
  {
    type: "strength_block",
    label: "Strength Block",
    description: "A shared 4–12 week lifting block, week by week.",
    namePlaceholder: "e.g. Autumn strength block",
  },
  {
    type: "race",
    label: "Race Prep",
    description: "Training for the same event, keeping each other to the plan.",
    namePlaceholder: "e.g. Spring half marathon",
  },
  {
    type: "nutrition_consistency",
    label: "Consistency Reset",
    description: "Support for logging consistently. Never calories or meals.",
    namePlaceholder: "e.g. Back to daily logging",
  },
];

/** What each kind of Circle is for, in a few words under its name. */
export const CIRCLE_PURPOSE: Record<GoalSpaceType, string> = {
  strength_block: "Getting stronger together",
  race: "Training for the same event",
  hybrid: "Lifting and running together",
  nutrition_consistency: "Keeping each other consistent",
  body_composition: "Keeping each other consistent",
};

export interface GoalSpace {
  id: string;
  type: GoalSpaceType;
  title: string;
  visibility: GoalSpaceVisibility;
  ownerId: string;
  /** Server-maintained; clients never write it. */
  memberCount: number;
  maxMembers: number;
  /** Optional finish line (race date / block end), YYYY-MM-DD. */
  targetDate: string | null;
  active: boolean;
  createdAt: number;
  /** CIRCLE-TARGET-LIFECYCLE — set when the owner wraps the Circle
   *  (server-written alongside active:false). Optional/additive; absent
   *  on every Circle created before the lifecycle callable shipped. */
  endedAt?: number | null;
}

export interface GoalSpaceMember {
  uid: string;
  /** Safe display projection ONLY — never health data. */
  displayName: string;
  photoURL: string | null;
  role: "owner" | "member";
  joinedAt: number;
  /** Their training week, server-written from their saved sessions; absent
   *  until it is counted, and when it may not be shown. */
  week?: CircleWeek | null;
  /** What they said of a week, for the week it was said in. */
  status?: { weekKey: string; value: CircleStatus; at: number } | null;
  /** False once they have switched their days off in this Circle. */
  sharesWeek?: boolean;
}

/**
 * The one thing about a member's training their Circle sees: which days of
 * the week they ran or lifted, and how many sessions they had planned.
 * Never a weight, a distance, a time or a route. The server counts it
 * (functions/lib/circleWeeks.js), and `ownCircleWeek` counts the viewer's
 * own the same way from the sessions on their phone.
 */
export interface CircleWeek {
  /** The week's Monday, "yyyy-MM-dd". */
  weekKey: string;
  /** Lifts on each day, Monday first. */
  lifts: number[];
  /** Runs on each day, Monday first. */
  runs: number[];
  /** The sessions the plan asks for in the week. */
  planned: number;
}

export interface GoalSpaceEvent {
  id: string;
  uid: string;
  kind: GoalSpaceEventKind;
  /** Bounded, optional note, sent with a shared session. */
  text: string | null;
  weekKey: string | null;
  /** Who cheered, on a `cheered` event, whose `uid` is the person cheered.
   *  Server-written, bounded. */
  supporterIds: string[];
  createdAt: number;
}

/** Private individual intent — owner-only, never shared as-is. */
export interface Journey {
  id: string;
  type: GoalSpaceType;
  title: string;
  /** The linked Circle, if the member invited anyone. */
  goalSpaceId: string | null;
  targetDate: string | null;
  createdAt: number;
}

// ── Privacy fence ────────────────────────────────────────────────

/** Field-name fragments that indicate raw health data. Any event
 *  payload containing one is rejected outright — the privacy contract
 *  is enforced in code, not just in review. */
const FORBIDDEN_FIELD_FRAGMENTS = [
  "calorie",
  "kcal",
  "macro",
  "protein",
  "carb",
  "fat",
  "weight",
  "bodyweight",
  "photo",
  "image",
  "url",
  "gps",
  "lat",
  "lng",
  "route",
  "location",
  "meal",
  "food",
];

const ALLOWED_EVENT_FIELDS = new Set([
  "id",
  "uid",
  "kind",
  "text",
  "weekKey",
  "createdAt",
]);

export interface EventPayloadCheck {
  ok: boolean;
  /** First violation, for logging — never user-facing. */
  reason?: string;
}

/**
 * The programmatic privacy fence: an event payload may contain ONLY
 * the allowlisted fields, a known kind, and bounded text. Anything
 * else — extra fields, forbidden field names, over-long notes —
 * is rejected before a write is attempted.
 */
export function checkEventPayload(
  payload: Record<string, unknown>
): EventPayloadCheck {
  for (const key of Object.keys(payload)) {
    if (!ALLOWED_EVENT_FIELDS.has(key)) {
      return { ok: false, reason: `unexpected field: ${key}` };
    }
    const lower = key.toLowerCase();
    if (FORBIDDEN_FIELD_FRAGMENTS.some((f) => lower.includes(f))) {
      return { ok: false, reason: `forbidden field: ${key}` };
    }
  }
  if (!GOAL_SPACE_EVENT_KINDS.includes(payload.kind as GoalSpaceEventKind)) {
    return { ok: false, reason: "unknown event kind" };
  }
  if (SERVER_ONLY_EVENT_KINDS.has(payload.kind as GoalSpaceEventKind)) {
    // Mirrors the rules: a cheer is written by the circleWeek callable only.
    return { ok: false, reason: "server-written kind (use the callable)" };
  }
  if (
    payload.text != null &&
    (typeof payload.text !== "string" ||
      payload.text.length > GOAL_SPACE_TEXT_MAX)
  ) {
    return { ok: false, reason: "text missing/over bound" };
  }
  return { ok: true };
}

// ── Boundary parse guards ────────────────────────────────────────

export function parseGoalSpace(data: unknown): GoalSpace | null {
  if (data == null || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const typeValid =
    d.type === "race" ||
    d.type === "strength_block" ||
    d.type === "body_composition" ||
    d.type === "nutrition_consistency" ||
    d.type === "hybrid";
  if (
    typeof d.id !== "string" ||
    !typeValid ||
    typeof d.title !== "string" ||
    (d.visibility !== "invite_only" && d.visibility !== "private") ||
    typeof d.ownerId !== "string" ||
    typeof d.memberCount !== "number" ||
    typeof d.maxMembers !== "number" ||
    typeof d.active !== "boolean" ||
    typeof d.createdAt !== "number"
  ) {
    return null;
  }
  return {
    id: d.id,
    type: d.type as GoalSpaceType,
    title: d.title.slice(0, GOAL_SPACE_TEXT_MAX),
    visibility: d.visibility,
    ownerId: d.ownerId,
    memberCount: d.memberCount,
    maxMembers: Math.min(d.maxMembers, GOAL_SPACE_MAX_MEMBERS),
    targetDate: typeof d.targetDate === "string" ? d.targetDate : null,
    active: d.active,
    createdAt: d.createdAt,
    endedAt: typeof d.endedAt === "number" ? d.endedAt : null,
  };
}

export function parseGoalSpaceEvent(data: unknown): GoalSpaceEvent | null {
  if (data == null || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (
    typeof d.id !== "string" ||
    typeof d.uid !== "string" ||
    !GOAL_SPACE_EVENT_KINDS.includes(d.kind as GoalSpaceEventKind) ||
    typeof d.createdAt !== "number"
  ) {
    return null;
  }
  return {
    id: d.id,
    uid: d.uid,
    kind: d.kind as GoalSpaceEventKind,
    text:
      typeof d.text === "string" ? d.text.slice(0, GOAL_SPACE_TEXT_MAX) : null,
    weekKey: typeof d.weekKey === "string" ? d.weekKey : null,
    supporterIds: Array.isArray(d.supporterIds)
      ? d.supporterIds
          .filter((s): s is string => typeof s === "string")
          .slice(0, CHEERERS_MAX)
      : [],
    createdAt: d.createdAt,
  };
}

const isDayKey = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The most of each a week is read as holding: every session is a cell on
 *  screen. The server stores no more (functions/lib/circleWeeks.js). */
export const DAY_SESSIONS_MAX = 9;
export const PLANNED_MAX = 21;

/** Seven whole counts, or null for anything else. */
function parseDayCounts(value: unknown): number[] | null {
  return Array.isArray(value) &&
    value.length === 7 &&
    value.every((n) => Number.isInteger(n) && n >= 0)
    ? (value as number[]).map((n) => Math.min(n, DAY_SESSIONS_MAX))
    : null;
}

function parseCircleWeek(data: unknown): CircleWeek | null {
  if (data == null || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const lifts = parseDayCounts(d.lifts);
  const runs = parseDayCounts(d.runs);
  if (!isDayKey(d.weekKey) || !lifts || !runs) return null;
  return {
    weekKey: d.weekKey,
    lifts,
    runs,
    planned:
      typeof d.planned === "number" && d.planned > 0
        ? Math.min(Math.round(d.planned), PLANNED_MAX)
        : 0,
  };
}

function parseCircleStatus(data: unknown): GoalSpaceMember["status"] {
  if (data == null || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  return isDayKey(d.weekKey) &&
    CIRCLE_STATUSES.includes(d.value as CircleStatus) &&
    typeof d.at === "number"
    ? { weekKey: d.weekKey, value: d.value as CircleStatus, at: d.at }
    : null;
}

/** A member as stored, with what is said of their week read safely: one
 *  malformed week is a member without one, never a broken sheet. */
export function parseGoalSpaceMember(data: unknown): GoalSpaceMember {
  const d = data as GoalSpaceMember;
  return {
    ...d,
    week: parseCircleWeek(d.week),
    status: parseCircleStatus(d.status),
    sharesWeek: d.sharesWeek !== false,
  };
}
