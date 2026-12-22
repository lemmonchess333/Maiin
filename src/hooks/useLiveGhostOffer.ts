import { useEffect, useMemo, useRef, useState } from "react";
import {
  readRaceRuns,
  readRecentRunTraces,
  readRunTraces,
  type SavedRun,
  type TracedRun,
} from "@/lib/savedRuns";
import {
  isRouteRun,
  routeDistanceBand,
  type GhostChoice,
  type RouteRun,
} from "@/lib/runGhost";
import {
  canChooseLiveGhost,
  followRouteGhost,
  liveGhostRun,
  nearbyRouteGhosts,
  type NearbyRouteGhost,
} from "@/lib/liveGhost";
import {
  canChooseRaceGhost,
  raceGhostOf,
  raceGhostOffer,
  type RaceGhostOffer,
  type RaceGhostRun,
} from "@/lib/raceGhost";

export interface UseLiveGhostOfferArgs {
  uid: string | null | undefined;
  /** True while on the pre-start waiting screens outdoors (false on treadmill
   *  or once the run has started). */
  enabled: boolean;
  /** Latest warm GPS fix before Start (used for automatic nearby route
   *  detection). */
  warmPoint: { lat: number; lon: number } | null;
  /** When arriving via RunDetail's "Run this route again", the clicked run
   *  itself so we can pull every past run on that route and race your best. */
  followRun: RouteRun | null;
  /** Run32 step 3: when starting today's catalogue goal race, its
   *  `raceGoal.eventSpaceId` so past editions of the same race can be raced
   *  by distance splits rather than GPS position. */
  raceEventSpaceId?: string | null;
  /** Display name for the catalogue race (e.g. `raceGoal.eventName`). */
  raceName?: string | null;
}

export interface LiveGhostOfferState {
  routes: NearbyRouteGhost[];
  selectedIndex: number;
  selectRoute: (index: number) => void;
  activeRoute: NearbyRouteGhost | null;
  /** Past editions of today's catalogue race (Run32 step 3), when present.
   *  Takes precedence over auto-discovered nearby routes on race day. */
  raceOffer: RaceGhostOffer | null;
  racing: boolean;
  setRacing: (on: boolean) => void;
  choice: GhostChoice;
  setChoice: (choice: GhostChoice) => void;
  canChoose: boolean;
  chosenGhost: RouteRun | null;
  chosenRaceGhost: RaceGhostRun | null;
  /** True when the route came explicitly from "Run this route again" rather
   *  than being auto-discovered near the current GPS fix. */
  fromFollowRun: boolean;
}

/**
 * Discovers raceable ghost runs before Start (Run32 steps 2 and 3):
 * - From RunDetail's "Run this route again": reads runs in that route's
 *   distance band once and builds the route's history, defaulting to racing
 *   your best (call 2).
 * - On race day for a catalogue race (`raceEventSpaceId`): reads the runner's
 *   own past editions of that race (`readRaceRuns`) and offers a distance-split
 *   ghost so separated starts and urban GPS drift never break the comparison.
 * - Otherwise, once a warm GPS fix arrives outdoors: reads up to 60 recent
 *   traced runs once per account and offers any route starting within 150 m
 *   that you have run at least twice (Apple Watch's Race Route rule, call 1).
 *
 * Offline or failed reads degrade quietly to no offer (or, for "Run this route
 * again", to racing the passed-in run itself).
 */
export function useLiveGhostOffer({
  uid,
  enabled,
  warmPoint,
  followRun,
  raceEventSpaceId = null,
  raceName = null,
}: UseLiveGhostOfferArgs): LiveGhostOfferState {
  const validFollow = followRun && isRouteRun(followRun) ? followRun : null;
  const fromFollowRun = validFollow !== null;
  const activeRaceId =
    !fromFollowRun && raceEventSpaceId ? raceEventSpaceId : null;

  const [followGroup, setFollowGroup] = useState<{
    uid: string;
    runId: string;
    group: NearbyRouteGhost;
  } | null>(null);

  const [raceCache, setRaceCache] = useState<{
    uid: string;
    eventSpaceId: string;
    runs: SavedRun[];
    resolvedName: string;
  } | null>(null);

  const [recentCache, setRecentCache] = useState<{
    uid: string;
    runs: TracedRun[];
  } | null>(null);
  const fetchedRecentForRef = useRef<string | null>(null);

  // Follow-route mode: read runs within the route's distance band to find
  // whether the runner has a faster best or newer last on this route.
  useEffect(() => {
    if (!uid || !enabled || !validFollow) return;
    let cancelled = false;
    void readRunTraces(uid, routeDistanceBand(validFollow.distance)).then(
      ({ runs }) => {
        if (cancelled) return;
        const group = followRouteGhost(validFollow, runs);
        if (group) {
          setFollowGroup({ uid, runId: validFollow.id, group });
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [uid, enabled, validFollow]);

  // Same-race mode (Run32 step 3): single-field equality read on the runner's
  // own runs of this catalogue race.
  useEffect(() => {
    if (!uid || !enabled || !activeRaceId) return;
    let cancelled = false;
    const providedName = raceName?.trim() ?? "";
    void Promise.all([
      readRaceRuns(uid, activeRaceId),
      providedName
        ? Promise.resolve(providedName)
        : import("@/features/spaces/spaceDefs")
            .then((m) => m.spaceDef(activeRaceId)?.name ?? "")
            .catch(() => ""),
    ]).then(([{ runs }, resolvedName]) => {
      if (cancelled) return;
      setRaceCache({
        uid,
        eventSpaceId: activeRaceId,
        runs,
        resolvedName,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [uid, enabled, activeRaceId, raceName]);

  // Nearby-start auto-discovery mode: one bounded read of recent traced runs
  // once a warm outdoor GPS fix exists.
  const hasWarmFix = warmPoint !== null;
  useEffect(() => {
    if (!uid || !enabled || fromFollowRun || !hasWarmFix) return;
    if (fetchedRecentForRef.current === uid) return;
    fetchedRecentForRef.current = uid;
    let cancelled = false;
    void readRecentRunTraces(uid, 60).then(({ runs }) => {
      if (cancelled) return;
      setRecentCache({ uid, runs });
    });
    return () => {
      cancelled = true;
    };
  }, [uid, enabled, fromFollowRun, hasWarmFix]);

  const raceOffer = useMemo<RaceGhostOffer | null>(() => {
    if (!enabled || !activeRaceId) return null;
    if (
      !raceCache ||
      raceCache.uid !== uid ||
      raceCache.eventSpaceId !== activeRaceId
    ) {
      return null;
    }
    return raceGhostOffer(activeRaceId, raceCache.runs, raceCache.resolvedName);
  }, [enabled, activeRaceId, raceCache, uid]);

  const routes = useMemo<NearbyRouteGhost[]>(() => {
    if (!enabled || raceOffer) return [];
    if (validFollow) {
      if (
        followGroup &&
        followGroup.uid === uid &&
        followGroup.runId === validFollow.id
      ) {
        return [followGroup.group];
      }
      const solo = followRouteGhost(validFollow, []);
      return solo ? [solo] : [];
    }
    if (!warmPoint || !recentCache || recentCache.uid !== uid) return [];
    return nearbyRouteGhosts(warmPoint, recentCache.runs);
  }, [
    enabled,
    raceOffer,
    validFollow,
    followGroup,
    uid,
    warmPoint,
    recentCache,
  ]);

  const [selectedIndex, setSelectedIndex] = useState(0);
  // Default ON when arriving from "Run this route again"; opt-in when
  // standing at a familiar start or on race day.
  const [racing, setRacing] = useState(fromFollowRun);
  const [choice, setChoice] = useState<GhostChoice>("best");

  const safeIndex =
    routes.length === 0 ? 0 : Math.min(selectedIndex, routes.length - 1);
  const activeRoute = routes[safeIndex] ?? null;
  const canChoose = raceOffer
    ? canChooseRaceGhost(raceOffer)
    : activeRoute
      ? canChooseLiveGhost(activeRoute)
      : false;
  const singleHistory = raceOffer
    ? raceOffer.times === 1
    : activeRoute
      ? activeRoute.times === 1
      : false;
  const effectiveChoice: GhostChoice = canChoose
    ? choice
    : singleHistory
      ? "last"
      : "best";
  const chosenRaceGhost =
    racing && raceOffer ? raceGhostOf(raceOffer, effectiveChoice) : null;
  const chosenGhost =
    !raceOffer && racing && activeRoute
      ? liveGhostRun(activeRoute, effectiveChoice)
      : null;

  return {
    routes,
    selectedIndex: safeIndex,
    selectRoute: (index: number) =>
      setSelectedIndex(
        Math.max(0, Math.min(index, Math.max(0, routes.length - 1)))
      ),
    activeRoute,
    raceOffer,
    racing,
    setRacing,
    choice: effectiveChoice,
    setChoice,
    canChoose,
    chosenGhost,
    chosenRaceGhost,
    fromFollowRun,
  };
}
