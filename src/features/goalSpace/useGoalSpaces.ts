/**
 * Goal Space client hook (GOALS-CORE-01, slice 4).
 *
 * Discovery: the membership callables maintain an owner-only journey
 * link (users/{uid}/journeys/{spaceId}) for every Circle — so the
 * client lists its Circles through the existing journeys rules with
 * no collection-group read surface. Space/member/event reads are
 * member-only (rules); membership WRITES go through the callables
 * exclusively. The one client-direct write — publishing a
 * milestone/needs-support-class event — passes the checkEventPayload
 * privacy fence before addDocGuarded, and the rules enforce the same
 * allowlist server-side. Weekly check-ins are SERVER-owned
 * (SOCIAL-FOCUS-01): setWeeklyFocus/backCheckIn go through callables
 * so the deterministic weekly event ID and the closed focus enum
 * can't be bypassed.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { db } from "@/lib/firebase";
import { addDocGuarded } from "@/lib/firestoreWrite";
import { logger } from "@/lib/logger";
import { localWeekKey } from "@/lib/dateHelpers";
import {
  checkEventPayload,
  parseGoalSpace,
  parseGoalSpaceEvent,
  type GoalSpace,
  type GoalSpaceEvent,
  type GoalSpaceEventKind,
  type GoalSpaceMember,
  type GoalSpaceType,
  type WeeklyFocus,
} from "./goalSpaceTypes";
import { describeJoinRejection } from "./joinRejection";
import { inviteCodeExpiresAt } from "./inviteCode";
import {
  MEETUPS_AHEAD_MAX,
  MEETUP_SHOWN_AFTER_START_MS,
  parseCircleMeetup,
  type CircleMeetup,
  type MeetupPlan,
} from "./circleMeetups";
import { describeMeetupRejection } from "./meetupRejection";
import { describeRenameRejection } from "./renameRejection";

/** A join either landed, or was refused for a reason worth showing. */
export type JoinOutcome = { ok: true } | { ok: false; reason: string };

/** goalSpaceWeeklyCheckIn's create/duplicate/update contract. */
export interface WeeklyCheckInResult {
  ok: boolean;
  eventId: string;
  duplicate: boolean;
  updated: boolean;
}

export interface CircleSummary {
  space: GoalSpace;
  /** Present only for the owner (from the create callable / doc). */
  inviteCode: string | null;
  /** When that code stops working (ms), alongside it; null without one. */
  inviteCodeExpiresAt: number | null;
}

/** A Circle's invite code as the owner holds it: the code and its expiry. */
export interface CircleInvite {
  inviteCode: string;
  inviteCodeExpiresAt: number;
}

/** The expiry a callable answered with, or the rule's own for a code made
 *  just now (a response from before the field existed). */
function answeredExpiry(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : inviteCodeExpiresAt({ createdAt: Date.now() });
}

export interface CircleDetail {
  members: GoalSpaceMember[];
  events: GoalSpaceEvent[];
  /** Meet-ups not yet over, soonest first (Run26 call 4). */
  meetups: CircleMeetup[];
}

/** A rename either landed, with the name as stored, or was refused for a
 *  reason worth showing (Run27 call 11). */
export type RenameOutcome =
  { ok: true; title: string } | { ok: false; reason: string };

/** A removal either landed, with the Circle as it now stands (null when it
 *  could not be read again), or did not. */
export type RemoveOutcome =
  { ok: true; circle: CircleSummary | null } | { ok: false };

/** Planning a meet-up either landed, or was refused for a reason worth
 *  showing. */
export type MeetupOutcome =
  { ok: true; meetupId: string } | { ok: false; reason: string };

/** A Circle's meet-ups not yet over, soonest first: at most the number a
 *  Circle may have ahead, so one read covers them all. */
function meetupsAhead(spaceId: string, now: number) {
  return query(
    collection(db, "goalSpaces", spaceId, "meetups"),
    where("startsAt", ">=", now - MEETUP_SHOWN_AFTER_START_MS),
    orderBy("startsAt"),
    limit(MEETUPS_AHEAD_MAX)
  );
}

function fns() {
  return getFunctions();
}

/** One Circle as its row and its sheet draw it, the invite code for its
 *  owner alone; null when there is no such Circle. */
async function readCircle(
  uid: string,
  spaceId: string
): Promise<CircleSummary | null> {
  const snap = await getDoc(doc(db, "goalSpaces", spaceId));
  if (!snap.exists()) return null;
  const data = snap.data();
  const space = parseGoalSpace(data);
  if (!space) return null;
  const inviteCode =
    space.ownerId === uid && typeof data.inviteCode === "string"
      ? data.inviteCode
      : null;
  return {
    space,
    inviteCode,
    inviteCodeExpiresAt: inviteCode === null ? null : inviteCodeExpiresAt(data),
  };
}

/** One read of the account's Circle index: its journey links, then each
 *  linked space, newest first. Only the journeys read can fail the list —
 *  a space removed since its link was written (or one the rules now deny)
 *  is skipped. */
async function readCircleIndex(uid: string): Promise<CircleSummary[]> {
  const links = await getDocs(collection(db, "users", uid, "journeys"));
  const spaceIds = links.docs
    .map((d) => d.data()?.goalSpaceId)
    .filter((id): id is string => typeof id === "string");
  const spaces = await Promise.all(
    // Removed since the link was written (or rules denied): skip it
    // rather than break the whole list.
    spaceIds.map((id) => readCircle(uid, id).catch(() => null))
  );
  return spaces
    .filter((s): s is CircleSummary => s !== null)
    .sort((a, b) => b.space.createdAt - a.space.createdAt);
}

/** A Circle's meet-ups ahead. A failed read is an empty list: the rest of
 *  the Circle still shows, and meet-ups are not its only content. */
async function readMeetups(spaceId: string): Promise<CircleMeetup[]> {
  try {
    const snap = await getDocs(meetupsAhead(spaceId, Date.now()));
    return snap.docs
      .map((d) => parseCircleMeetup({ id: d.id, ...d.data() }))
      .filter((m): m is CircleMeetup => m !== null);
  } catch (err) {
    logger.error("goalSpaces: meet-ups read failed", err);
    return [];
  }
}

export function useGoalSpaces(uid: string | undefined) {
  /* The Circle list, stamped with the account it was read for; null until
     a read settles. `loading`, `circles` and `loadFailed` are derived from
     it against the CURRENT uid, so an account switch reads as loading in
     the very render that carries the new uid — cleared from an effect,
     the list would first commit a render with the previous account's
     Circles.
     SOCIAL-HOME-01: `failed` keeps a failed list read distinguishable
     from a genuinely empty Circle list — the Together surface renders a
     retry affordance for the former and the cold-start selector for the
     latter. Cleared on any successful reload. */
  const [listing, setListing] = useState<{
    uid: string;
    circles: CircleSummary[];
    failed: boolean;
  } | null>(null);
  const current = uid !== undefined && listing?.uid === uid ? listing : null;

  // CIRCLE-INDEX-TRUST-01: request-generation guard. Every reload bumps
  // the counter and captures its own generation; a completion only
  // commits state if it's still the current generation. This closes the
  // account-switch and overlapping-refresh races — a late account-A read
  // (or a superseded refresh) can no longer overwrite newer state, so
  // account A's Circle titles can't flash while account B resolves. The
  // uid stamp above hides a list read for any other account; the two
  // together give the "own the index by uid + generation" property.
  const genRef = useRef(0);

  /** Reads the list again, and resolves to what it holds; null when it
   *  could not be read. */
  const readList = useCallback((): Promise<CircleSummary[] | null> => {
    if (!uid) return Promise.resolve(null);
    const myGen = ++genRef.current;
    const isCurrent = () => genRef.current === myGen;
    return readCircleIndex(uid).then(
      (circles) => {
        // Superseded by a newer reload / account switch — drop this result.
        if (isCurrent()) setListing({ uid, circles, failed: false });
        return circles;
      },
      (err: unknown) => {
        if (isCurrent()) {
          logger.error("goalSpaces: list failed", err);
          setListing({ uid, circles: [], failed: true });
        }
        return null;
      }
    );
  }, [uid]);
  const reload = useCallback(async (): Promise<void> => {
    await readList();
  }, [readList]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const createCircle = useCallback(
    async (input: {
      type: GoalSpaceType;
      title: string;
      targetDate?: string;
    }): Promise<({ spaceId: string } & CircleInvite) | null> => {
      try {
        const call = httpsCallable(fns(), "createGoalSpace");
        const res = await call(input);
        await reload();
        const data = res.data as {
          spaceId: string;
          inviteCode: string;
          inviteCodeExpiresAt?: unknown;
        };
        return {
          spaceId: data.spaceId,
          inviteCode: data.inviteCode,
          inviteCodeExpiresAt: answeredExpiry(data.inviteCodeExpiresAt),
        };
      } catch (err) {
        logger.error("goalSpaces: create failed", err);
        return null;
      }
    },
    [reload]
  );

  /** The owner's new invite code: the old one stops working at once.
   *  Server-owned (the space doc is rules-locked), so the list reloads to
   *  carry the new code into every summary. */
  const renewInviteCode = useCallback(
    async (spaceId: string): Promise<CircleInvite | null> => {
      try {
        const call = httpsCallable(fns(), "renewGoalSpaceInviteCode");
        const res = await call({ spaceId });
        await reload();
        const data = res.data as {
          inviteCode: string;
          inviteCodeExpiresAt?: unknown;
        };
        return {
          inviteCode: data.inviteCode,
          inviteCodeExpiresAt: answeredExpiry(data.inviteCodeExpiresAt),
        };
      } catch (err) {
        logger.error("goalSpaces: renew invite code failed", err);
        return null;
      }
    },
    [reload]
  );

  /** Run27 call 11: the owner renames a Circle. Server-owned (the space
   *  doc is rules-locked), so the list reloads to carry the new name into
   *  every row; the refusal comes back in words. */
  const renameCircle = useCallback(
    async (spaceId: string, title: string): Promise<RenameOutcome> => {
      try {
        const res = await httpsCallable(
          fns(),
          "renameGoalSpace"
        )({ spaceId, title });
        await reload();
        const data = res.data as { title?: unknown };
        return {
          ok: true,
          title: typeof data.title === "string" ? data.title : title,
        };
      } catch (err) {
        logger.error("goalSpaces: rename failed", err);
        return { ok: false, reason: describeRenameRejection(err) };
      }
    },
    [reload]
  );

  const joinCircle = useCallback(
    // Accepts the raw pasted/typed code. The server resolves any accepted
    // form — a short code (K7P4-9M2H), or the legacy spaceId.token string —
    // so the client stays format-agnostic.
    //
    // The refusal is carried back rather than collapsed to `false`: the
    // server distinguishes a full circle, a closed one, a wrong code and a
    // tripped rate limit, and the caller is the only place that can say
    // which. `describeJoinRejection` owns the translation; the log keeps
    // the raw error for reporting either way.
    async (code: string): Promise<JoinOutcome> => {
      try {
        await httpsCallable(fns(), "joinGoalSpace")({ code });
        await reload();
        return { ok: true };
      } catch (err) {
        logger.error("goalSpaces: join failed", err);
        return { ok: false, reason: describeJoinRejection(err) };
      }
    },
    [reload]
  );

  const leaveCircle = useCallback(
    async (spaceId: string): Promise<boolean> => {
      try {
        await httpsCallable(fns(), "leaveGoalSpace")({ spaceId });
        await reload();
        return true;
      } catch (err) {
        logger.error("goalSpaces: leave failed", err);
        return false;
      }
    },
    [reload]
  );

  /** The owner takes a member out: they lose the Circle at once, and the
   *  server changes its invite code so the old one can't bring them back.
   *  The Circle is read again for that code and its new count. */
  const removeMember = useCallback(
    async (spaceId: string, memberUid: string): Promise<RemoveOutcome> => {
      if (!uid) return { ok: false };
      try {
        await httpsCallable(
          fns(),
          "removeGoalSpaceMember"
        )({ spaceId, memberUid });
      } catch (err) {
        logger.error("goalSpaces: remove member failed", err);
        return { ok: false };
      }
      const [circle] = await Promise.all([
        readCircle(uid, spaceId).catch(() => null),
        reload(),
      ]);
      return { ok: true, circle };
    },
    [uid, reload]
  );

  /** Who is in a Circle and what has happened in it, or null when it could
   *  not be read. Never an empty Circle for a failed read: the sheet would
   *  say nobody else is in it. "left" when its owner has taken this person
   *  out: the read is refused, and the list, read again, no longer has it. */
  const loadDetail = useCallback(
    async (spaceId: string): Promise<CircleDetail | "left" | null> => {
      try {
        const ownCheckInRef = uid
          ? doc(db, "goalSpaces", spaceId, "events", `${uid}_${localWeekKey()}`)
          : null;
        const [membersSnap, eventsSnap, ownCheckInSnap, meetups] =
          await Promise.all([
            getDocs(collection(db, "goalSpaces", spaceId, "members")),
            getDocs(
              query(
                collection(db, "goalSpaces", spaceId, "events"),
                orderBy("createdAt", "desc"),
                limit(30)
              )
            ),
            // With no signal, reading a check-in nobody has made fails,
            // and the members and events the phone holds do not.
            ownCheckInRef
              ? getDoc(ownCheckInRef).catch((err: unknown) => {
                  logger.warn("goalSpaces: own check-in read failed", err);
                  return null;
                })
              : null,
            readMeetups(spaceId),
          ]);
        const members = membersSnap.docs
          .map((d) => d.data() as GoalSpaceMember)
          .sort((a, b) => a.joinedAt - b.joinedAt);
        // A Circle always has its reader in it. With no signal, one this
        // phone has never read answers with no members rather than failing.
        if (!members.some((m) => m.uid === uid)) {
          throw new Error("the reader is not in the members read");
        }
        const events = eventsSnap.docs
          .map((d) => parseGoalSpaceEvent({ id: d.id, ...d.data() }))
          .filter((e): e is GoalSpaceEvent => e !== null);
        // The 30-event window can age out the member's OWN current-week
        // check-in (focus changes deliberately preserve createdAt) —
        // and the "Set vs Change weekly focus" state derives from it.
        // The deterministic doc ID makes the direct read cheap.
        if (ownCheckInSnap?.exists()) {
          const own = parseGoalSpaceEvent({
            id: ownCheckInSnap.id,
            ...ownCheckInSnap.data(),
          });
          if (own && !events.some((e) => e.id === own.id)) {
            events.push(own);
            events.sort((a, b) => b.createdAt - a.createdAt);
          }
        }
        return { members, events, meetups };
      } catch (err) {
        // A refusal alone could be the connection's or the sign-in's fault.
        if ((err as { code?: string } | null)?.code === "permission-denied") {
          const listed = await readList();
          if (listed && !listed.some((c) => c.space.id === spaceId))
            return "left";
        }
        logger.error("goalSpaces: detail failed", err);
        return null;
      }
    },
    [uid, readList]
  );

  /** Publish a summary-only event. The privacy fence runs CLIENT-side
   *  too so a coding mistake fails loudly before the rules reject it.
   *  weekly_check_in is excluded at the TYPE level — a caller passing
   *  it would compile, pass local state, then silently fail at the
   *  fence; the callable (setWeeklyFocus) is the only check-in path. */
  const publishEvent = useCallback(
    async (
      spaceId: string,
      kind: Exclude<GoalSpaceEventKind, "weekly_check_in">,
      text?: string
    ): Promise<boolean> => {
      if (!uid) return false;
      // A text-less event omits the field rather than writing null: the
      // fence and the reader both treat an absent text as "nothing to
      // say", and the field is only ever meaningful as a string.
      const trimmed = text?.trim() ? text.trim().slice(0, 200) : null;
      const payload: Record<string, unknown> = {
        uid,
        kind,
        ...(trimmed ? { text: trimmed } : {}),
        weekKey: null,
        createdAt: Date.now(),
      };
      const check = checkEventPayload(payload);
      if (!check.ok) {
        logger.error("goalSpaces: event blocked by privacy fence", check);
        return false;
      }
      try {
        await addDocGuarded(
          collection(db, "goalSpaces", spaceId, "events"),
          payload
        );
        return true;
      } catch (err) {
        logger.error("goalSpaces: event write failed", err);
        return false;
      }
    },
    [uid]
  );

  /** SOCIAL-FOCUS-01 — set (or change) this week's check-in + focus.
   *  Server-owned: the callable writes the deterministic
   *  ${uid}_${weekKey} event, so re-submitting can only land on the
   *  same doc. weekKey is the member's LOCAL week (localWeekKey) —
   *  the server validates, never recomputes. */
  const setWeeklyFocus = useCallback(
    async (
      spaceId: string,
      weeklyFocus: WeeklyFocus | null
    ): Promise<WeeklyCheckInResult | null> => {
      try {
        const call = httpsCallable(fns(), "goalSpaceWeeklyCheckIn");
        const res = await call({
          spaceId,
          weekKey: localWeekKey(),
          weeklyFocus,
        });
        return res.data as WeeklyCheckInResult;
      } catch (err) {
        logger.error("goalSpaces: weekly check-in failed", err);
        return null;
      }
    },
    []
  );

  /** CIRCLE-TARGET-LIFECYCLE — owner resolves a Circle whose target
   *  date has passed. `continue` needs a future YYYY-MM-DD; `wrap`
   *  ends the Circle. Server-owned (the space doc is rules-locked), so
   *  on success we reload to pick up the authoritative new state. */
  const resolveTarget = useCallback(
    async (
      spaceId: string,
      action: "continue" | "wrap",
      newTargetDate?: string
    ): Promise<boolean> => {
      try {
        const call = httpsCallable(fns(), "resolveGoalSpaceTarget");
        await call({ spaceId, action, newTargetDate });
        await reload();
        return true;
      } catch (err) {
        logger.error("goalSpaces: resolveTarget failed", err);
        return false;
      }
    },
    [reload]
  );

  /** Back another member's weekly focus (bounded, idempotent). */
  const backCheckIn = useCallback(
    async (
      spaceId: string,
      eventId: string
    ): Promise<{ ok: boolean; alreadyBacked: boolean } | null> => {
      try {
        const call = httpsCallable(fns(), "backGoalSpaceCheckIn");
        const res = await call({ spaceId, eventId });
        return res.data as { ok: boolean; alreadyBacked: boolean };
      } catch (err) {
        logger.error("goalSpaces: back failed", err);
        return null;
      }
    },
    []
  );

  /** Run26 call 4: plan a meet-up. The server writes it and tells the
   *  other members; a refusal comes back in words. */
  const planMeetup = useCallback(
    async (spaceId: string, plan: MeetupPlan): Promise<MeetupOutcome> => {
      try {
        const res = await httpsCallable(
          fns(),
          "circleMeetup"
        )({ action: "plan", spaceId, meetup: plan });
        const data = res.data as { meetupId?: unknown };
        return { ok: true, meetupId: String(data.meetupId ?? "") };
      } catch (err) {
        logger.error("goalSpaces: meet-up plan failed", err);
        return { ok: false, reason: describeMeetupRejection(err) };
      }
    },
    []
  );

  /** Say you're in, or that you can't make it. The list as stored, or a
   *  refusal in words. */
  const setMeetupGoing = useCallback(
    async (
      spaceId: string,
      meetupId: string,
      going: boolean
    ): Promise<
      { ok: true; going: string[] } | { ok: false; reason: string }
    > => {
      try {
        const res = await httpsCallable(
          fns(),
          "circleMeetup"
        )({ action: going ? "going" : "notGoing", spaceId, meetupId });
        const data = res.data as { going?: unknown };
        return {
          ok: true,
          going: Array.isArray(data.going)
            ? data.going.filter((s): s is string => typeof s === "string")
            : [],
        };
      } catch (err) {
        logger.error("goalSpaces: meet-up answer failed", err);
        return { ok: false, reason: describeMeetupRejection(err) };
      }
    },
    []
  );

  /** Call a meet-up off: its organiser or the Circle's owner. */
  const cancelMeetup = useCallback(
    async (spaceId: string, meetupId: string): Promise<boolean> => {
      try {
        await httpsCallable(
          fns(),
          "circleMeetup"
        )({ action: "cancel", spaceId, meetupId });
        return true;
      } catch (err) {
        logger.error("goalSpaces: meet-up cancel failed", err);
        return false;
      }
    },
    []
  );

  return {
    loading: uid !== undefined && current === null,
    circles: current?.circles ?? [],
    loadFailed: current?.failed ?? false,
    reload,
    createCircle,
    renewInviteCode,
    renameCircle,
    joinCircle,
    leaveCircle,
    removeMember,
    loadDetail,
    publishEvent,
    setWeeklyFocus,
    backCheckIn,
    resolveTarget,
    planMeetup,
    setMeetupGoing,
    cancelMeetup,
  };
}
