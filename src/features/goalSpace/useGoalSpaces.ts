/**
 * Goal Space client hook (GOALS-CORE-01, slice 4).
 *
 * Discovery: the membership callables maintain an owner-only journey
 * link (users/{uid}/journeys/{spaceId}) for every Circle — so the
 * client lists its Circles through the existing journeys rules with
 * no collection-group read surface. Space/member/event reads are
 * member-only (rules); membership WRITES go through the callables
 * exclusively. The one client-direct write — sharing a session with its note —
 * passes the checkEventPayload privacy fence before addDocGuarded, and
 * the rules enforce the same allowlist server-side. Everything about a
 * Circle's week is SERVER-owned: the `circleWeek` callable brings the
 * weeks up to date, and writes cheers, statuses and the switch that
 * hides someone's days.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { db } from "@/lib/firebase";
import { addDocGuarded } from "@/lib/firestoreWrite";
import { logger } from "@/lib/logger";
import { localDateString, localWeekKey } from "@/lib/dateHelpers";
import {
  GOAL_SPACE_MAX_MEMBERS,
  checkEventPayload,
  parseGoalSpace,
  parseGoalSpaceEvent,
  parseGoalSpaceMember,
  type CircleStatus,
  type GoalSpace,
  type GoalSpaceEvent,
  type GoalSpaceEventKind,
  type GoalSpaceMember,
  type GoalSpaceType,
} from "./goalSpaceTypes";
import { weeksAreBehind } from "./circleWeek";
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

/** The callable behind a Circle's week (functions/index.js `circleWeek`). */
const askCircleWeek = (asked: Record<string, unknown>) =>
  httpsCallable(fns(), "circleWeek")(asked);

/** When this session last asked for each refresh (`refreshWeeks`). */
const WEEKS_ASKED_AT = new Map<string, number>();
const ASK_AGAIN_MS = 60 * 60 * 1000;

/** Who is in a Circle, as they joined. */
async function readMembers(spaceId: string): Promise<GoalSpaceMember[]> {
  const snap = await getDocs(collection(db, "goalSpaces", spaceId, "members"));
  return snap.docs
    .map((d) => parseGoalSpaceMember(d.data()))
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

/** What a phone asked the server to make, and the id it gave it. */
interface Draft {
  asked: string;
  id: string;
}

/** The id for what is being asked for. The same request tried again after a
 *  lost answer keeps its id, so the server finds the one it already made;
 *  changed words are a new one. Cleared by its caller once one has landed. */
function draftId(ref: RefObject<Draft | null>, asked: unknown): string {
  const words = JSON.stringify(asked);
  if (ref.current?.asked !== words) {
    ref.current = { asked: words, id: crypto.randomUUID() };
  }
  return ref.current.id;
}

/** One Circle as its row and its sheet draw it, the invite code for its
 *  owner alone; null when there is no such Circle. */
async function readCircle(
  uid: string,
  spaceId: string,
  read: typeof getDoc = getDoc
): Promise<CircleSummary | null> {
  const snap = await read(doc(db, "goalSpaces", spaceId));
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

function newestFirst(circles: CircleSummary[]): CircleSummary[] {
  return [...circles].sort((a, b) => b.space.createdAt - a.space.createdAt);
}

/** One read of the account's Circle index: its journey links, then each
 *  linked space, newest first. A space removed since its link was written,
 *  or one the rules now deny, is skipped.
 *
 *  Fails when the links can't be read, and when it finds no Circle without
 *  the server saying there are none: with no signal, a phone that has never
 *  read this account's links answers with an empty list. `serverOnly` takes
 *  nothing from the phone's own copy, and fails if any of it can't be
 *  reached. */
async function readCircleIndex(
  uid: string,
  { serverOnly = false } = {}
): Promise<CircleSummary[]> {
  const readLinks: typeof getDocs = serverOnly ? getDocsFromServer : getDocs;
  const readSpace: typeof getDoc = serverOnly ? getDocFromServer : getDoc;
  const links = await readLinks(collection(db, "users", uid, "journeys"));
  const spaceIds = links.docs
    .map((d) => d.data()?.goalSpaceId)
    .filter((id): id is string => typeof id === "string");
  let unreached = false;
  const found = await Promise.all(
    spaceIds.map((id) =>
      readCircle(uid, id, readSpace).catch((err: { code?: string } | null) => {
        if (err?.code !== "permission-denied") unreached = true;
        return null;
      })
    )
  );
  const circles = found.filter((c): c is CircleSummary => c !== null);
  if (
    serverOnly
      ? unreached
      : circles.length === 0 && (unreached || links.metadata.fromCache)
  ) {
    throw new Error("The circles could not be read: no connection");
  }
  return newestFirst(circles);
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

  /** Shows what the server has just answered, at once, and reads the list
   *  again behind it. Only the server's own copy replaces what is shown: a
   *  failed read, or the phone's copy from before the change, leaves it.
   *  With no list on show there is nothing to change, so it is read. */
  const showAnswer = useCallback(
    (change: (circles: CircleSummary[]) => CircleSummary[]): void => {
      if (!uid) return;
      if (current === null || current.failed) {
        void reload();
        return;
      }
      setListing((prev) =>
        prev?.uid === uid && !prev.failed
          ? { ...prev, circles: change(prev.circles) }
          : prev
      );
      const myGen = ++genRef.current;
      readCircleIndex(uid, { serverOnly: true }).then(
        (circles) => {
          if (genRef.current === myGen)
            setListing({ uid, circles, failed: false });
        },
        (err: unknown) => {
          logger.warn("goalSpaces: list refresh failed", err);
        }
      );
    },
    [uid, current, reload]
  );

  /** `change` made to one Circle in the list. */
  const showCircle = useCallback(
    (spaceId: string, change: (circle: CircleSummary) => CircleSummary) =>
      showAnswer((circles) =>
        circles.map((c) => (c.space.id === spaceId ? change(c) : c))
      ),
    [showAnswer]
  );

  const circleDraft = useRef<Draft | null>(null);
  const meetupDraft = useRef<Draft | null>(null);

  const createCircle = useCallback(
    async (input: {
      type: GoalSpaceType;
      title: string;
      targetDate?: string;
    }): Promise<({ spaceId: string } & CircleInvite) | null> => {
      if (!uid) return null;
      try {
        const call = httpsCallable(fns(), "createGoalSpace");
        const res = await call({
          ...input,
          spaceId: draftId(circleDraft, [uid, input]),
        });
        circleDraft.current = null;
        const data = res.data as {
          spaceId: string;
          inviteCode: string;
          inviteCodeExpiresAt?: unknown;
        };
        const invite = {
          inviteCode: data.inviteCode,
          inviteCodeExpiresAt: answeredExpiry(data.inviteCodeExpiresAt),
        };
        const space: GoalSpace = {
          id: data.spaceId,
          type: input.type,
          title: input.title.trim(),
          visibility: "invite_only",
          ownerId: uid,
          memberCount: 1,
          maxMembers: GOAL_SPACE_MAX_MEMBERS,
          targetDate: input.targetDate ?? null,
          active: true,
          createdAt: Date.now(),
        };
        // Listed already when an earlier try made it and its answer was lost.
        showAnswer((circles) =>
          circles.some((c) => c.space.id === space.id)
            ? circles
            : newestFirst([...circles, { space, ...invite }])
        );
        return { spaceId: data.spaceId, ...invite };
      } catch (err) {
        logger.error("goalSpaces: create failed", err);
        return null;
      }
    },
    [uid, showAnswer]
  );

  /** The owner's new invite code: the old one stops working at once.
   *  Server-owned (the space doc is rules-locked), so the list takes the
   *  code the server answered with. */
  const renewInviteCode = useCallback(
    async (spaceId: string): Promise<CircleInvite | null> => {
      try {
        const call = httpsCallable(fns(), "renewGoalSpaceInviteCode");
        const res = await call({ spaceId });
        const data = res.data as {
          inviteCode: string;
          inviteCodeExpiresAt?: unknown;
        };
        const invite = {
          inviteCode: data.inviteCode,
          inviteCodeExpiresAt: answeredExpiry(data.inviteCodeExpiresAt),
        };
        showCircle(spaceId, (c) => ({ ...c, ...invite }));
        return invite;
      } catch (err) {
        logger.error("goalSpaces: renew invite code failed", err);
        return null;
      }
    },
    [showCircle]
  );

  /** Run27 call 11: the owner renames a Circle. Server-owned (the space
   *  doc is rules-locked), so the list takes the name the server stored;
   *  the refusal comes back in words. */
  const renameCircle = useCallback(
    async (spaceId: string, title: string): Promise<RenameOutcome> => {
      try {
        const res = await httpsCallable(
          fns(),
          "renameGoalSpace"
        )({ spaceId, title });
        const data = res.data as { title?: unknown };
        const stored = typeof data.title === "string" ? data.title : title;
        showCircle(spaceId, (c) => ({
          ...c,
          space: { ...c.space, title: stored },
        }));
        return { ok: true, title: stored };
      } catch (err) {
        logger.error("goalSpaces: rename failed", err);
        return { ok: false, reason: describeRenameRejection(err) };
      }
    },
    [showCircle]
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
        // A Circle whose start lost its answer may be the one left: starting
        // another by the same name must not ask for it again.
        circleDraft.current = null;
        showAnswer((circles) => circles.filter((c) => c.space.id !== spaceId));
        return true;
      } catch (err) {
        logger.error("goalSpaces: leave failed", err);
        return false;
      }
    },
    [showAnswer]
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
        const [members, eventsSnap, meetups] = await Promise.all([
          readMembers(spaceId),
          getDocs(
            query(
              collection(db, "goalSpaces", spaceId, "events"),
              orderBy("createdAt", "desc"),
              limit(30)
            )
          ),
          readMeetups(spaceId),
        ]);
        // A Circle always has its reader in it. With no signal, one this
        // phone has never read answers with no members rather than failing.
        if (!members.some((m) => m.uid === uid)) {
          throw new Error("the reader is not in the members read");
        }
        const events = eventsSnap.docs
          .map((d) => parseGoalSpaceEvent({ id: d.id, ...d.data() }))
          .filter((e): e is GoalSpaceEvent => e !== null);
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
   *  `cheered` is excluded at the TYPE level: a caller passing it would
   *  compile and then fail at the fence, and `cheer` is its one path. */
  const publishEvent = useCallback(
    async (
      spaceId: string,
      kind: Exclude<GoalSpaceEventKind, "cheered">,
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

  /** Bring a Circle's weeks up to date and read its members again. Asked at
   *  most once an hour for the same people in the same week: what the server
   *  could not bring to this week (someone whose Monday has not come yet,
   *  someone restricted) it cannot the next minute either. Null when there
   *  is nothing newer to show. */
  const refreshWeeks = useCallback(
    async (
      spaceId: string,
      members: readonly GoalSpaceMember[]
    ): Promise<GoalSpaceMember[] | null> => {
      const today = localDateString();
      if (!uid || !weeksAreBehind(members, today)) return null;
      const asked = [
        uid,
        spaceId,
        localWeekKey(),
        ...members.map((m) => m.uid).sort(),
      ].join(":");
      const last = WEEKS_ASKED_AT.get(asked);
      if (last !== undefined && Date.now() - last < ASK_AGAIN_MS) return null;
      WEEKS_ASKED_AT.set(asked, Date.now());
      try {
        await askCircleWeek({ action: "refresh", spaceId });
        return await readMembers(spaceId);
      } catch (err) {
        WEEKS_ASKED_AT.delete(asked);
        logger.warn("goalSpaces: weeks refresh failed", err);
        return null;
      }
    },
    [uid]
  );

  /** Cheer members on, each once a day. Resolves to everyone in `to` who
   *  now has this person's cheer; null when it could not be sent. */
  const cheer = useCallback(
    async (spaceId: string, to: string[]): Promise<string[] | null> => {
      try {
        const res = await askCircleWeek({
          action: "cheer",
          spaceId,
          to,
          today: localDateString(),
        });
        const { cheered } = res.data as { cheered?: unknown };
        return Array.isArray(cheered)
          ? cheered.filter((u): u is string => typeof u === "string")
          : [];
      } catch (err) {
        logger.error("goalSpaces: cheer failed", err);
        return null;
      }
    },
    []
  );

  /** Say how this week is going, or take it back with null. */
  const setStatus = useCallback(
    async (spaceId: string, status: CircleStatus | null): Promise<boolean> => {
      try {
        await askCircleWeek({
          action: "status",
          spaceId,
          status,
          today: localDateString(),
        });
        return true;
      } catch (err) {
        logger.error("goalSpaces: status failed", err);
        return false;
      }
    },
    []
  );

  /** Show this person's training days in a Circle, or stop. */
  const setSharesWeek = useCallback(
    async (spaceId: string, shares: boolean): Promise<boolean> => {
      try {
        await askCircleWeek({ action: "share", spaceId, shares });
        return true;
      } catch (err) {
        logger.error("goalSpaces: sharing failed", err);
        return false;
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

  /** Run26 call 4: plan a meet-up. The server writes it and tells the
   *  other members; a refusal comes back in words. */
  const planMeetup = useCallback(
    async (spaceId: string, plan: MeetupPlan): Promise<MeetupOutcome> => {
      try {
        const res = await httpsCallable(
          fns(),
          "circleMeetup"
        )({
          action: "plan",
          spaceId,
          meetupId: draftId(meetupDraft, [uid, spaceId, plan]),
          meetup: plan,
        });
        meetupDraft.current = null;
        const data = res.data as { meetupId?: unknown };
        return { ok: true, meetupId: String(data.meetupId ?? "") };
      } catch (err) {
        logger.error("goalSpaces: meet-up plan failed", err);
        return { ok: false, reason: describeMeetupRejection(err) };
      }
    },
    [uid]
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
    refreshWeeks,
    cheer,
    setStatus,
    setSharesWeek,
    resolveTarget,
    planMeetup,
    setMeetupGoing,
    cancelMeetup,
  };
}
