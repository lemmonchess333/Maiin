import { track as trackSocialEvent } from "@/lib/socialAnalytics";
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  collection,
  query,
  onSnapshot,
  doc,
  Timestamp,
  getDocs,
  orderBy,
  limit,
  getDoc,
  where,
} from "firebase/firestore";
import { setDocGuarded, deleteDocGuarded } from "@/lib/firestoreWrite";
import { db } from "@/lib/firebase";
import { useUid } from "@/lib/auth";
import { toast } from "@/lib/toast";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import { useBlockedUsers } from "@/hooks/useBlockedUsers";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { showRestrictedToast } from "@/lib/accountRestriction";
import { logger } from "@/lib/logger";
import { DISPLAY_NAME_MAX } from "@/lib/displayNameLimit";
import { THEME } from "@/lib/theme";
import {
  resolveTier,
  isTierAchieved,
  type ChallengeTier,
} from "./challengeTiers";
import { parseLocalDate } from "@/lib/dateHelpers";
import { useLiveParticipationProgress } from "./useLiveParticipationProgress";

// Re-exported so existing importers (ChallengeCard, tests) keep one import site.
// The tier logic lives in ./challengeTiers (mirrored server-side).
export { resolveTier, isTierAchieved };
export type { ChallengeTier };

export const TIER_COLORS: Record<ChallengeTier, string> = {
  bronze: THEME.tier.bronze,
  silver: THEME.tier.silver,
  gold: THEME.tier.gold,
};

export interface Challenge {
  id: string;
  name: string;
  description: string;
  type: string;
  metric: string;
  icon: string;
  tiers: { bronze: number; silver: number; gold: number };
  startDate: Timestamp;
  endDate: Timestamp;
  participantCount: number;
  season?: string;
  /** PR 5: target distance in metres for `fastest_effort` challenges
   *  (e.g. 5000 = fastest 5K). Ignored for other metrics. */
  targetDistance?: number;
  /** PR 5: shared collective target for `group_goal` challenges (e.g.
   *  "100km combined this month"). When present, the UI renders a
   *  collective progress bar above the leaderboard instead of the
   *  per-user tier ladder. The `tiers` field is still set to a stub
   *  (gold = collectiveTarget) so existing sync logic doesn't break. */
  collectiveTarget?: number;
  /** A community goal's total: every saved run in its window, joined or
   *  not, in whole metres. Server-written (functions/lib/communityGoal.js);
   *  read through `collectiveTotal`. */
  collectiveMeters?: number;
  /** How many people have a run in that total. Server-written. */
  collectiveRunners?: number;
}

export interface ChallengeParticipant {
  currentValue: number;
  tierAchieved: ChallengeTier | null;
  joinedAt: Timestamp;
  displayName?: string;
  /**
   * Denormalised avatar URL — stored at join time so leaderboard
   * entries can render without a per-user profile fetch. Absent on
   * pre-W1d participant docs; the UI falls back to initials.
   */
  photoURL?: string;
  uid?: string;
  /** Place on the board, shared by a tie (1, 1, 3). Set by
   *  `rankLeaderboard`, never stored. */
  rank?: number;
}

/**
 * A board in the order it is shown, each entry with its place. Equal
 * values share a place and the next value skips the places they took
 * (1, 1, 3). Within a tie entries go by name, so who sits first is not
 * decided by how account ids happen to sort. A time-based metric
 * (fastest_effort) ranks the lowest value first.
 */
export function rankLeaderboard(
  entries: readonly ChallengeParticipant[],
  metric: string
): ChallengeParticipant[] {
  const ascending = metric === "fastest_effort";
  const sorted = [...entries].sort((a, b) => {
    const byValue = ascending
      ? a.currentValue - b.currentValue
      : b.currentValue - a.currentValue;
    if (byValue !== 0) return byValue;
    const byName = (a.displayName ?? "").localeCompare(
      b.displayName ?? "",
      "en-GB",
      { sensitivity: "base" }
    );
    if (byName !== 0) return byName;
    return (a.uid ?? "") < (b.uid ?? "")
      ? -1
      : (a.uid ?? "") > (b.uid ?? "")
        ? 1
        : 0;
  });
  let rank = 0;
  return sorted.map((entry, i) => {
    if (i === 0 || entry.currentValue !== sorted[i - 1].currentValue) {
      rank = i + 1;
    }
    return { ...entry, rank };
  });
}

/* ── Local-day challenge window (mirror of the server's crediting rule) ──
 *
 * The server credits an activity by its LOCAL calendar day against the
 * challenge's UTC [startDate, endDate) window, as day-key strings
 * (functions/lib/challengeActivityWindow.js — fail-closed, pinned). The
 * client used to gate "active" and the countdown on the UTC INSTANT
 * instead, and the two disagree by up to a day at period boundaries: an NZ
 * user at local Aug 1 09:00 saw July's card promise "3h left" while the
 * server was already refusing to credit July with their Aug-1-dated runs —
 * and a UTC-negative user saw "Ended" while their Jul-31-dated runs still
 * credited fine (probe sweep 2026-08-05, verifier-confirmed HIGH).
 *
 * These helpers make the card's promise and the server's crediting the SAME
 * predicate: a challenge is active for you exactly while an activity logged
 * TODAY (your local day) would credit it, and it "ends" at YOUR local
 * midnight of the end day. A cross-test pins this equal to the server
 * predicate on shared fixtures (challengeWindowParity.cross.test.ts).
 * This is also what keeps the rollover's one-day-early materialisation
 * invisible: a not-yet-started challenge fails `startKey <= today` and
 * never renders as a second live card.
 */

/** UTC day key of a boundary instant (the timestamp IS the UTC-midnight
 *  boundary marker, so UTC extraction — never local — recovers the key). */
export function boundaryDayKey(
  value: Timestamp | Date | undefined | null
): string | null {
  const d =
    value instanceof Date
      ? value
      : value && typeof value.toDate === "function"
        ? value.toDate()
        : null;
  if (!d || !Number.isFinite(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

/** Would an activity logged on `localDayKey` credit this challenge?
 *  Identical semantics to the server's challengeContainsActivityDate. */
export function isChallengeActiveOnDay(
  c: { startDate?: Timestamp | Date; endDate?: Timestamp | Date },
  localDayKey: string
): boolean {
  const startKey = boundaryDayKey(c.startDate);
  const endKey = boundaryDayKey(c.endDate);
  if (!startKey || !endKey || startKey >= endKey) return false;
  return startKey <= localDayKey && localDayKey < endKey;
}

/** The instant this challenge ends FOR THIS DEVICE: local midnight of the
 *  end day — the moment a newly logged activity stops crediting it. */
export function challengeLocalEndMs(
  endDate: Timestamp | Date | undefined | null
): number | null {
  const endKey = boundaryDayKey(endDate);
  if (!endKey) return null;
  return parseLocalDate(endKey).getTime();
}

/**
 * How long a challenge has left, for the person's own day: "6 days left",
 * "3 hours left", "40 min left". The units are words or spaced "min",
 * never "40m" (forty metres, in an app that counts distance). The last
 * hour counts in minutes and never reads below "1 min left" while the
 * challenge is live, so it cannot sit on "0 hours left".
 */
export function getTimeRemaining(
  endDate: Timestamp | Date,
  now: number = Date.now()
): string {
  const endMs = challengeLocalEndMs(endDate);
  if (endMs === null) return "";
  const ms = endMs - now;
  if (ms <= 0) return "Ended";
  const days = Math.floor(ms / 86400000);
  if (days > 1) return `${days} days left`;
  const hours = Math.floor(ms / 3600000);
  if (hours >= 1) return hours === 1 ? "1 hour left" : `${hours} hours left`;
  const minutes = Math.max(1, Math.floor(ms / 60000));
  return `${minutes} min left`;
}

/** The user's participant doc for each tracked challenge, keyed by
 *  challenge id: present for the ones they have joined. The reads go
 *  together: the page holds its placeholders until they have all landed
 *  (`loading` below), so the wait is one round trip and not one for
 *  every challenge. */
async function readMyProgress(
  uid: string,
  tracked: readonly TrackedChallenge[]
): Promise<Record<string, ChallengeParticipant>> {
  const snaps = await Promise.all(
    tracked.map((ch) =>
      getDoc(doc(db, "challenges", ch.id, "participants", uid))
    )
  );
  const prog: Record<string, ChallengeParticipant> = {};
  snaps.forEach((snap, i) => {
    if (snap.exists())
      prog[tracked[i].id] = snap.data() as ChallengeParticipant;
  });
  return prog;
}

/** What the progress and leaderboard reads need from a challenge. */
type TrackedChallenge = Pick<Challenge, "id" | "metric">;

/** How far back the listener reaches: the finale window's seven days, and
 *  one more, since a challenge ends at local midnight of its UTC end day,
 *  up to half a day after its stored `endDate`. Challenges are never
 *  deleted, so an unbounded listener grew by a hundred-odd a year, and
 *  every one of them changing re-ran the reads below for every viewer. */
const CHALLENGE_LOOKBACK_MS = 8 * 86_400_000;

/** A stable key for a list of challenges: their ids and metrics, sorted.
 *  The reads below follow it, so a snapshot that changes only a
 *  challenge's `participantCount` (every join or leave, anywhere) starts
 *  none of them. */
function trackedKeyOf(lists: readonly (readonly Challenge[])[]): string {
  return JSON.stringify(
    lists
      .flat()
      .map((c) => [c.id, c.metric])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  );
}

export function useChallenges() {
  const uid = useUid();
  const todayKey = useLocalDateKey();
  // A restricted account can leave a challenge but not join one (S4e).
  const { isRestricted } = useRestrictedStatus(uid ?? undefined);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  /* Finale window (social features pass, 2026-07): challenges that ended
     within the last 7 days. The active list drops ended challenges, which
     meant a challenge you fought through simply VANISHED at its end date —
     no result, no closure. These feed the finale card in ChallengeList;
     progress + leaderboards load for them too. */
  const [endedChallenges, setEndedChallenges] = useState<Challenge[]>([]);
  const [progressState, setProgressState] = useState<{
    uid: string;
    values: Record<string, ChallengeParticipant>;
  } | null>(null);
  const sessionRef = useRef<{ uid: string | null; active: boolean } | null>(
    null
  );
  useEffect(() => {
    const session = { uid, active: true };
    sessionRef.current = session;
    return () => {
      session.active = false;
    };
  }, [uid]);
  const setMyProgress = useCallback(
    (
      update: (
        previous: Record<string, ChallengeParticipant>
      ) => Record<string, ChallengeParticipant>
    ) => {
      const session = sessionRef.current;
      if (!uid || !session?.active || session.uid !== uid) return;
      setProgressState((previous) => ({
        uid,
        values: update(previous?.uid === uid ? previous.values : {}),
      }));
    },
    [uid]
  );
  const liveProgress = useLiveParticipationProgress<ChallengeParticipant>(uid, [
    ...challenges,
    ...endedChallenges,
  ]);
  const myProgress = useMemo(() => {
    const combined = {
      ...(progressState?.uid === uid ? progressState.values : {}),
    };
    for (const [id, value] of Object.entries(liveProgress)) {
      if (value === null) delete combined[id];
      else combined[id] = value;
    }
    return combined;
  }, [uid, progressState, liveProgress]);
  /* Each board as read, unranked. Ranked below without anyone either side
     of a block with the viewer (S4a pin 2, Polish3 call 1), so a block
     made or lifted re-ranks the boards without reading them again. */
  const [rawBoards, setRawBoards] = useState<
    Record<string, { metric: string; entries: ChallengeParticipant[] }>
  >({});
  const { blocked, ready: blockedReady = true } = useBlockedUsers();
  const leaderboards = useMemo(() => {
    if (!blockedReady) return {};
    const boards: Record<string, ChallengeParticipant[]> = {};
    for (const [id, { metric, entries }] of Object.entries(rawBoards)) {
      boards[id] = rankLeaderboard(
        entries.filter((p) => !p.uid || !blocked.has(p.uid)),
        metric
      );
    }
    return boards;
  }, [rawBoards, blocked, blockedReady]);
  /* True until the listener below has answered once, with challenges or
     an error. Only an answer ends it, never a timer: on a slow connection
     a timer runs out before the first answer, Together then says "No
     active challenges" of challenges it has not read, and the page under
     that line moves when the week's card takes its place. */
  const [listLoading, setListLoading] = useState(true);
  /* The list the phone holds is not known to be the server's: the read
     failed, or the phone has no challenges cached and has not reached the
     server (offline, or before its first answer). "No active challenges"
     would then be a guess, so the card says what happened instead. */
  const [listUnconfirmed, setListUnconfirmed] = useState(false);
  /* The account whose own places in the challenges have been read, or
     whose read has failed. Until then nobody can say which challenges the
     person is in, and drawing them as not joined is a guess: the weekly
     card offers Join and Discover lists every challenge, then the joined
     ones move up into Your challenges and push the league and Circles
     down a row each. */
  const [membershipReadFor, setMembershipReadFor] = useState<string | null>(
    null
  );
  /* The account whose boards have been read, whatever each read came to.
     The weekly card's leaders come from its board, a read after the
     person's own places, so the card keeps their room until then. */
  const [boardsReadFor, setBoardsReadFor] = useState<string | null>(null);

  // Upcoming definitions may not change at midnight. The day dependency also
  // re-reads the cached snapshot on app resume, without needing a server write.
  useEffect(() => {
    /* Read-only subscription, gated on `user` so it runs after Firebase
       auth resolves. Challenge definitions are SERVER-OWNED: the
       rolloverChallenges scheduled Cloud Function materialises the current
       weekly/monthly/seasonal/fastest-5k/group-goal docs (Admin SDK), and
       Firestore rules deny client creates on /challenges. The client used to
       seed these here via seedChallenges() — removed: a browser shouldn't
       create global product metadata (the same lesson the repo applied to
       retired default crews).

       The dep on `user` is the uid object reference; AuthProvider holds it
       stable for the session so this doesn't re-run gratuitously. */
    if (!uid) return;

    let subscribed = true;
    const unsub = onSnapshot(
      query(
        collection(db, "challenges"),
        where(
          "endDate",
          ">",
          Timestamp.fromMillis(Date.now() - CHALLENGE_LOOKBACK_MS)
        )
      ),
      /* With metadata changes, the server's answer arrives even when it
         changes nothing in an empty list the phone already held, so an
         empty list from the cache is not left standing as the truth. */
      { includeMetadataChanges: true },
      (snap) => {
        if (!subscribed) return;
        const now = new Date();
        const all = snap.docs.map(
          (d) => ({ id: d.id, ...d.data() }) as Challenge
        );
        // Active = an activity logged TODAY (local day) would credit it —
        // the server's own predicate, so the card never promises counting
        // the server will refuse, and the rollover's one-day-early docs
        // stay hidden until their day arrives locally. A doc with no end
        // date is not in the query, and the server credits none.
        const active = all.filter((c) => isChallengeActiveOnDay(c, todayKey));
        const FINALE_WINDOW_MS = 7 * 86_400_000;
        const ended = all.filter((c) => {
          const endMs = challengeLocalEndMs(c.endDate);
          return (
            endMs !== null &&
            endMs <= now.getTime() &&
            endMs > now.getTime() - FINALE_WINDOW_MS
          );
        });
        setChallenges(active);
        setEndedChallenges(ended);
        setListUnconfirmed(snap.empty && snap.metadata.fromCache);
        setListLoading(false);
      },
      () => {
        if (!subscribed) return;
        setChallenges([]);
        setListUnconfirmed(true);
        setListLoading(false);
      }
    );
    return () => {
      subscribed = false;
      unsub();
    };
  }, [uid, todayKey]);

  const trackedKey = trackedKeyOf([challenges, endedChallenges]);
  const tracked = useMemo(
    (): TrackedChallenge[] =>
      (JSON.parse(trackedKey) as [string, Challenge["metric"]][]).map(
        ([id, metric]) => ({ id, metric })
      ),
    [trackedKey]
  );
  /* The person's own values, as a key: the boards are read again when
     their own standing moves, not when anything else in the snapshot
     does. */
  const ownValuesKey = JSON.stringify(
    tracked.map(({ id }) => myProgress[id]?.currentValue ?? null)
  );
  /* Bumped by pull-to-refresh, so the boards are read again with it. */
  const [boardsNonce, setBoardsNonce] = useState(0);

  /* Pull-to-refresh still reloads every goal (SOC-P1d). Participation goals
     additionally receive live server backfill/edit results; those snapshots
     override this one-shot read, including observed membership deletions. */
  const loadMyProgress = useCallback((): Promise<void> => {
    const session = sessionRef.current;
    if (!uid || !session?.active || session.uid !== uid || tracked.length === 0)
      return Promise.resolve();
    // State is set in the continuation, once every read has landed, so
    // the effect below that starts the reads sets nothing synchronously.
    return readMyProgress(uid, tracked).then(
      (values) => {
        if (session.active && sessionRef.current === session) {
          setProgressState({ uid, values });
          setMembershipReadFor(uid);
        }
      },
      (error: unknown) => {
        // A read that failed has still finished: the page stops waiting
        // and shows the challenges as someone not in them sees them, and
        // pull-to-refresh reads again. The caller still hears of it.
        if (session.active && sessionRef.current === session)
          setMembershipReadFor(uid);
        throw error;
      }
    );
  }, [uid, tracked]);

  useEffect(() => {
    void loadMyProgress();
  }, [loadMyProgress]);

  const refreshProgress = useCallback((): Promise<void> => {
    setBoardsNonce((n) => n + 1);
    return loadMyProgress();
  }, [loadMyProgress]);

  useEffect(() => {
    if (!uid || tracked.length === 0) return;
    let active = true;
    const load = async () => {
      const results = await Promise.allSettled(
        tracked.map(async (ch) => {
          /* Sort direction depends on the challenge's metric semantics.
             For SUM-style metrics higher is better (desc). For fastest_effort
             lower wins (asc) and 0 entries are excluded. */
          const isTimeBased = ch.metric === "fastest_effort";
          const qRef = isTimeBased
            ? query(
                collection(db, "challenges", ch.id, "participants"),
                where("currentValue", ">", 0),
                orderBy("currentValue", "asc"),
                limit(20)
              )
            : query(
                collection(db, "challenges", ch.id, "participants"),
                orderBy("currentValue", "desc"),
                limit(20)
              );
          const snap = await getDocs(qRef);
          return [
            ch.id,
            {
              metric: ch.metric,
              entries: snap.docs.map(
                (d) => ({ uid: d.id, ...d.data() }) as ChallengeParticipant
              ),
            },
          ] as const;
        })
      );
      if (!active) return;
      const boards: Record<
        string,
        { metric: string; entries: ChallengeParticipant[] }
      > = {};
      for (const res of results) {
        if (res.status === "fulfilled") {
          const [id, board] = res.value;
          boards[id] = board;
        }
      }
      setRawBoards(boards);
      setBoardsReadFor(uid);
    };
    void load();
    return () => {
      active = false;
    };
  }, [uid, tracked, ownValuesKey, boardsNonce]);

  /** Joins a challenge. Resolves true once the person is in it, so the
   *  caller can confirm the join; false when nothing changed. */
  const joinChallenge = useCallback(
    async (challengeId: string): Promise<boolean> => {
      const session = sessionRef.current;
      if (!uid || !session?.active || session.uid !== uid) return false;
      if (isRestricted) {
        showRestrictedToast();
        return false;
      }
      try {
        const participantRef = doc(
          db,
          "challenges",
          challengeId,
          "participants",
          uid
        );
        // Already a participant (double-tap, stale UI state)? Re-creating
        // would be an UPDATE in rules terms — rejected by the server-owned
        // currentValue/tierAchieved lockdown — and resetting progress on
        // rejoin would be wrong anyway. Just resync local state.
        const existingSnap = await getDoc(participantRef);
        if (existingSnap.exists()) {
          if (!session.active || sessionRef.current !== session) return false;
          const data = existingSnap.data();
          setMyProgress((prev) => ({
            ...prev,
            [challengeId]: {
              currentValue: (data.currentValue as number) ?? 0,
              tierAchieved: (data.tierAchieved as ChallengeTier | null) ?? null,
              joinedAt: (data.joinedAt as Timestamp) ?? Timestamp.now(),
            },
          }));
          return true;
        }
        // The board shows the name and photo the public profile shows:
        // that name is the one the word filter screens, and the rules
        // refuse any other. With no public name the row carries none and
        // the board says "Athlete".
        const profileSnap = await getDoc(
          doc(db, "users", uid, "public", "profile")
        );
        const publicProfile = profileSnap.exists() ? profileSnap.data() : {};
        const name =
          typeof publicProfile.displayName === "string" &&
          publicProfile.displayName.length > 0 &&
          publicProfile.displayName.length <= DISPLAY_NAME_MAX
            ? publicProfile.displayName
            : null;
        const photoURL =
          typeof publicProfile.photoURL === "string" && publicProfile.photoURL
            ? publicProfile.photoURL
            : null;
        if (!session.active || sessionRef.current !== session) return false;
        await setDocGuarded(participantRef, {
          currentValue: 0,
          tierAchieved: null,
          joinedAt: Timestamp.now(),
          ...(name ? { displayName: name } : {}),
          ...(photoURL ? { photoURL } : {}),
        });
        if (!session.active || sessionRef.current !== session) return false;
        // participantCount is maintained server-side by the
        // onChallengeParticipantCreated/Deleted triggers — the parent
        // challenge doc is server-owned (rules deny client writes). The old
        // client-side increment() here was already rejected by those rules,
        // throwing AFTER the participant write landed and surfacing a false
        // "Couldn't join the challenge. Try again." toast.
        setMyProgress((prev) => ({
          ...prev,
          [challengeId]: {
            currentValue: 0,
            tierAchieved: null,
            joinedAt: Timestamp.now(),
          },
        }));
        // onChallengeParticipantCreated backfills sessions already logged
        // this week/month asynchronously. Watch this participant doc briefly
        // so Weekly Warrior / mileage / strength counts update as soon as
        // the server writes them, without holding persistent listeners on
        // unjoined challenges.
        let stopWatch = () => {};
        const timer = setTimeout(() => stopWatch(), 15_000);
        stopWatch = onSnapshot(
          participantRef,
          (snap) => {
            if (!session.active || sessionRef.current !== session) {
              clearTimeout(timer);
              stopWatch();
              return;
            }
            if (!snap.exists()) return;
            const data = snap.data() as ChallengeParticipant;
            if ((data.currentValue ?? 0) > 0) {
              setMyProgress((prev) => ({ ...prev, [challengeId]: data }));
              clearTimeout(timer);
              stopWatch();
            }
          },
          () => {
            clearTimeout(timer);
            stopWatch();
          }
        );
        trackSocialEvent("challenge_joined", { challengeId });
        return true;
      } catch (error) {
        if (!session.active || sessionRef.current !== session) return false;
        logger.error("[Challenges] Join failed:", error);
        toast.error("Couldn’t join the challenge. Try again.");
        return false;
      }
    },
    [uid, isRestricted, setMyProgress]
  );

  const leaveChallenge = useCallback(
    async (challengeId: string) => {
      const session = sessionRef.current;
      if (!uid || !session?.active || session.uid !== uid) return;
      try {
        await deleteDocGuarded(
          doc(db, "challenges", challengeId, "participants", uid)
        );
        if (!session.active || sessionRef.current !== session) return;
        // participantCount recomputed server-side by the participant-delete
        // trigger (see joinChallenge note).
        setMyProgress((prev) => {
          const n = { ...prev };
          delete n[challengeId];
          return n;
        });
      } catch (error) {
        if (!session.active || sessionRef.current !== session) return;
        logger.error("[Challenges] Leave failed:", error);
        toast.error("Couldn’t leave the challenge. Try again.");
      }
    },
    [uid, setMyProgress]
  );

  /* 2026-06-07 audit (HIGH): challenge progress is SERVER-OWNED.
     currentValue + tierAchieved on participants/{uid} are written ONLY
     by the Admin SDK triggers (syncChallengeProgress /
     syncFastestEffortProgress in functions/index.js), which the
     firestore.rules participant block now enforces — a client write to
     either field is rejected. The old client `updateProgress()` wrote a
     client-computed currentValue/tierAchieved directly, which the server
     then incremented on top of, baking a forged base value into the
     world-readable leaderboard. It had no callers (progress is driven by
     run/workout saves → triggers), so it is removed rather than neutered.
     The UI derives tier from currentValue + challenge tiers at render
     time via resolveTier (see ChallengeCard); the stored tierAchieved is
     a server-written denormalisation, still read but never client-written. */

  /* Loading until the challenges are known and, where there are any, the
     person's own places in them: the two answers every card on the page
     is drawn from. It ends on an answer, never on a clock. */
  const loading =
    listLoading || (tracked.length > 0 && membershipReadFor !== uid);

  const myChallenges = challenges.filter((c) => !!myProgress[c.id]);
  const availableChallenges = challenges.filter((c) => !myProgress[c.id]);
  // Finale candidates: ended in the last 7 days AND the user took part.
  const myEndedChallenges = endedChallenges.filter((c) => !!myProgress[c.id]);

  return {
    challenges,
    myChallenges,
    availableChallenges,
    myEndedChallenges,
    myProgress,
    leaderboards,
    loading,
    /** No challenges, but the server has not said so: the read failed, or
     *  the phone has none cached and has not reached the server. */
    listUnconfirmed: !listLoading && listUnconfirmed,
    /** The boards have not been read yet for this account: a board that
     *  is missing then is still on its way, not one that failed. */
    boardsLoading:
      tracked.length > 0 && (boardsReadFor !== uid || !blockedReady),
    joinChallenge,
    leaveChallenge,
    /** SOC-P1d: on-demand progress refetch, preserving newer live participation
     *  snapshots and cascading leaderboard reads — the pull-to-refresh handle. */
    refreshProgress,
    restricted: isRestricted,
  };
}
