/**
 * Directory data for the Community Spaces carousel (Spc1 PR2; races
 * plan PR2 adds the race-kind rows).
 *
 * Static reads: interest Spaces request an aggregate count plus the
 * caller's membership; race cards only need membership. Apply country
 * and distance filtering before querying. The read promises are shared by
 * every mounted copy of the hook, keyed by user and Space, so the Feed,
 * the Together directory and People open at once read each Space once,
 * and changing a filter does not reload interest counts. The share empties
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
  doc,
  getCountFromServer,
  getDoc,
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

/** Membership reads shared by mounted copies, keyed `${uid}:${spaceId}`.
 *  Split from member counts so membership-only callers (`skipCounts: true`,
 *  like FeedView and PeopleView) and full callers (`SpacesDirectory`) share
 *  the same `getDoc` promises instead of firing duplicate membership reads. */
const sharedMemberships = new Map<string, Promise<boolean>>();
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
  for (const key of [...sharedMemberships.keys()]) {
    if (matches(key)) sharedMemberships.delete(key);
  }
  for (const key of [...sharedCounts.keys()]) {
    if (matches(key)) sharedCounts.delete(key);
  }
  generation += 1;
  for (const listener of generationListeners) listener();
}

function readJoined(uid: string, spaceId: string): Promise<boolean> {
  const key = `${uid}:${spaceId}`;
  const existing = sharedMemberships.get(key);
  if (existing) return existing;
  const read = getDoc(doc(db, "spaces", spaceId, "members", uid))
    .then((snap) => snap.exists())
    .catch(() => {
      if (sharedMemberships.get(key) === read) sharedMemberships.delete(key);
      return false;
    });
  sharedMemberships.set(key, read);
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

async function readMembership(
  uid: string,
  def: SpaceDef,
  skipCounts = false
): Promise<Membership> {
  const needCount = !skipCounts && def.kind !== "race";
  const [memberCount, joined] = await Promise.all([
    needCount ? readMemberCount(uid, def.id) : Promise.resolve(null),
    readJoined(uid, def.id),
  ]);
  return { memberCount, joined };
}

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
  }>({ uid, nonce, values: {}, done: false });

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
      const values = await Promise.all(
        defs.map(
          async (def) =>
            [def.id, await readMembership(uid, def, skipCounts)] as const
        )
      );
      if (cancelled) return;
      // A read that failed has left the share, and shows as not joined:
      // that one is asked again at the next look.
      const whole = defs.every((def) => {
        const key = `${uid}:${def.id}`;
        return (
          sharedMemberships.has(key) &&
          (skipCounts || def.kind === "race" || sharedCounts.has(key))
        );
      });
      answered.current = whole ? { asked, at: Date.now() } : null;
      setLoaded({
        uid,
        nonce: asOf,
        values: Object.fromEntries(values),
        done: true,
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
  /** True once this account's membership reads have answered, so the
   *  `joined` flags are known rather than defaulted to false. */
  const ready =
    enabled && loaded.done && loaded.uid === uid && loaded.nonce === nonce;
  return { entries, upcomingRaces, refresh, ready };
}
