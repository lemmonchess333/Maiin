/**
 * Directory data for the Community Spaces carousel (Spc1 PR2; races
 * plan PR2 adds the race-kind rows).
 *
 * Static reads: an aggregate count for each interest Space, and one query
 * for every Space the caller is in. That was a read per Space, forty-nine
 * of them on Together's first draw, and Firestore answers in the order it
 * is asked: the circles and challenges under the row waited behind them
 * for up to two seconds, and People's suggestions, which need the joined
 * ids, waited for them all. The read promises are shared by every mounted
 * copy of the hook, so the Feed, the Together directory and People open at
 * once ask once, and changing a filter asks nothing. The share empties
 * when the last copy unmounts; a join or leave (`invalidateSpacesDirectory`)
 * and `refresh()` clear it too. Social itself stays mounted behind the other
 * tabs, so a copy coming back keeps the answers it is showing for a few
 * minutes (`keptRead`): each look at Social read every Space's membership.
 *
 * `includeRaces`: the Together directory lists race Spaces. The Feed and
 * People pass it too, for the joined ids only: a race Space you joined
 * counts for My communities and for "Also in" suggestions.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  collection,
  collectionGroup,
  getCountFromServer,
  getDocs,
  query,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useUid } from "@/lib/auth";
import { localDateString } from "@/lib/dateHelpers";
import { keptRead, type KeptRead } from "@/lib/keptRead";
import {
  filterRaceDefs,
  UK_RACE_FILTERS,
  type RaceBrowseFilters,
} from "./raceBrowse";
import { SPACE_DEFS, type SpaceDef } from "./spaceDefs";
import {
  directoryResolvedRaceDefs,
  useRaceEventOverrides,
} from "./raceEventOverrides";

export interface SpaceDirectoryEntry {
  def: SpaceDef;
  /** null while loading or when the count read failed. */
  memberCount: number | null;
  joined: boolean;
}

const INTEREST_DEFS = SPACE_DEFS.filter((d) => d.kind === "interest");

type Membership = Pick<SpaceDirectoryEntry, "memberCount" | "joined">;

/** The ids of the Spaces each account is in, shared by mounted copies:
 *  null for a read that failed. Split from member counts so membership-only
 *  callers (`skipCounts: true`, like FeedView and PeopleView) and full
 *  callers (`SpacesDirectory`) share the one answer. */
const sharedMemberships = new Map<
  string,
  Promise<ReadonlySet<string> | null>
>();
/** Member counts, keyed `${uid}:${spaceId}`. */
const sharedCounts = new Map<string, Promise<number | null>>();
let mountedCopies = 0;
/** Bumped when the share is cleared, so mounted copies read again. */
let generation = 0;
const generationListeners = new Set<() => void>();

function subscribeGeneration(listener: () => void): () => void {
  generationListeners.add(listener);
  return () => generationListeners.delete(listener);
}
const currentGeneration = () => generation;

/** Forget what the directory read for this account (one Space, or all),
 *  and have every mounted copy read it again: after a join or a leave. */
export function invalidateSpacesDirectory(uid: string, spaceId?: string): void {
  const matches = (key: string) =>
    spaceId ? key === `${uid}:${spaceId}` : key.startsWith(`${uid}:`);
  sharedMemberships.delete(uid);
  for (const key of [...sharedCounts.keys()]) {
    if (matches(key)) sharedCounts.delete(key);
  }
  generation += 1;
  for (const listener of generationListeners) listener();
}

/** Every Space this account is in, from its own member rows, which the
 *  rules let it list wherever they are. Circles keep their members in a
 *  collection of the same name, so only a Space's rows count here. */
function readJoined(uid: string): Promise<ReadonlySet<string> | null> {
  const existing = sharedMemberships.get(uid);
  if (existing) return existing;
  const read = getDocs(
    query(collectionGroup(db, "members"), where("uid", "==", uid))
  )
    .then((snap) => {
      const joined = new Set(
        snap.docs
          .map((d) => d.ref.path.split("/"))
          .filter(([top]) => top === "spaces")
          .map(([, spaceId]) => spaceId)
      );
      // With no signal, a phone that has never read these answers with none.
      if (joined.size === 0 && snap.metadata.fromCache)
        throw new Error("The Spaces could not be read: no connection");
      return joined;
    })
    .catch(() => {
      if (sharedMemberships.get(uid) === read) sharedMemberships.delete(uid);
      return null;
    });
  sharedMemberships.set(uid, read);
  return read;
}

function readMemberCount(uid: string, spaceId: string): Promise<number | null> {
  const key = `${uid}:${spaceId}`;
  const existing = sharedCounts.get(key);
  if (existing) return existing;
  const read = getCountFromServer(collection(db, "spaces", spaceId, "members"))
    .then((snap) => snap.data().count ?? null)
    .catch(() => {
      if (sharedCounts.get(key) === read) sharedCounts.delete(key);
      return null;
    });
  sharedCounts.set(key, read);
  return read;
}

/** Whether a card for this Space says how many people are in it. */
const showsCount = (def: SpaceDef, skipCounts: boolean) =>
  !skipCounts && def.kind !== "race";

export function useSpacesDirectory(
  includeRaces = false,
  filters: RaceBrowseFilters = UK_RACE_FILTERS,
  options?: { skipCounts?: boolean; enabled?: boolean }
) {
  const skipCounts = options?.skipCounts === true;
  const enabled = options?.enabled !== false;
  const overrides = useRaceEventOverrides(enabled && includeRaces);
  const todayKey = localDateString();
  const upcomingRaces = useMemo(
    () => (includeRaces ? directoryResolvedRaceDefs(overrides, todayKey) : []),
    [includeRaces, overrides, todayKey]
  );
  const { country, distance } = filters;
  const defs = useMemo(
    () => [
      ...INTEREST_DEFS,
      ...filterRaceDefs(upcomingRaces, { country, distance }),
    ],
    [upcomingRaces, country, distance]
  );
  const uid = useUid();
  const nonce = useSyncExternalStore(
    subscribeGeneration,
    currentGeneration,
    currentGeneration
  );
  const [loaded, setLoaded] = useState<{
    uid: typeof uid;
    nonce: number;
    values: Record<string, Membership>;
    done: boolean;
    /** The memberships could not be read: nothing says which are joined. */
    failed: boolean;
  }>({ uid, nonce, values: {}, done: false, failed: false });

  useEffect(() => {
    mountedCopies += 1;
    return () => {
      mountedCopies -= 1;
      if (mountedCopies === 0) {
        sharedMemberships.clear();
        sharedCounts.clear();
      }
    };
  }, []);

  const answered = useRef<KeptRead | null>(null);
  useEffect(() => {
    if (!uid || !enabled) return;
    /* Asked of the share itself, not `nonce`: a store that changed behind a
       hidden tab does not draw it again when it comes back, so a join made
       on another page would still be the old number here. */
    const asOf = currentGeneration();
    const asked = [uid, asOf, defs, skipCounts];
    if (keptRead(answered.current, asked)) return;
    let cancelled = false;
    (async () => {
      const [joined, counts] = await Promise.all([
        readJoined(uid),
        Promise.all(
          defs.map((def) =>
            showsCount(def, skipCounts) ? readMemberCount(uid, def.id) : null
          )
        ),
      ]);
      if (cancelled) return;
      const values = defs.map((def, i): [string, Membership] => [
        def.id,
        { memberCount: counts[i], joined: joined?.has(def.id) ?? false },
      ]);
      // A read that failed has left the share, and shows as not joined:
      // that one is asked again at the next look.
      const whole =
        sharedMemberships.has(uid) &&
        defs.every(
          (def) =>
            !showsCount(def, skipCounts) || sharedCounts.has(`${uid}:${def.id}`)
        );
      answered.current = whole ? { asked, at: Date.now() } : null;
      setLoaded({
        uid,
        nonce: asOf,
        values: Object.fromEntries(values),
        done: true,
        failed: joined === null,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [uid, nonce, defs, skipCounts, enabled]);

  // Always derive from the current filter; old requests cannot flash stale rows
  // or expose a previous account's Joined flags during an identity change.
  // Memoised: callers key effects on this list (People's suggestions take
  // the joined ids from it), and a new array every render re-ran those
  // effects every render, a fetch loop for as long as People was open.
  const entries = useMemo<SpaceDirectoryEntry[]>(
    () =>
      defs.map((def) => ({
        def,
        memberCount: null,
        joined: false,
        ...(loaded.uid === uid && loaded.nonce === nonce
          ? loaded.values[def.id]
          : undefined),
      })),
    [defs, loaded, uid, nonce]
  );
  const refresh = useCallback(() => {
    if (uid) invalidateSpacesDirectory(uid);
  }, [uid]);
  /** True once this account's membership read has settled. The `joined`
   *  flags are then known, unless it `failed`: they are all false then, and
   *  that is not an account in no Space. */
  const ready =
    enabled && loaded.done && loaded.uid === uid && loaded.nonce === nonce;
  return {
    entries,
    upcomingRaces,
    refresh,
    ready,
    failed: ready && loaded.failed,
  };
}
