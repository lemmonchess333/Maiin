import type { FeedItem } from "@/hooks/useSocialFeed";
import { createdAtMs } from "@/lib/activityFeedItem";
import {
  addLocalDays,
  localDateString,
  startOfLocalWeek,
} from "@/lib/dateHelpers";

export type ProfileSportIdentity = "hybrid" | "lifting" | "running" | "none";

export type ProfileDotKind = "none" | "lift" | "run" | "both";

export interface ProfileDotCell {
  dateKey: string;
  kind: ProfileDotKind;
  inFuture: boolean;
}

export interface ProfileDotMatrix {
  weeks: ProfileDotCell[][];
  activeDays: number;
  hasLift: boolean;
  hasRun: boolean;
}

export interface ProfileWeekSplit {
  liftCount: number;
  runCount: number;
  liftPct: number;
  runPct: number;
}

export interface ProfileRunHighlight {
  postId: string;
  distanceM: number;
  avgPaceSecPerKm?: number;
  hasPr: boolean;
}

export interface ProfileLiftHighlight {
  postId: string;
  volumeKg: number;
  prCount: number;
  title?: string;
}

export interface ProfileHighlights {
  run: ProfileRunHighlight | null;
  lift: ProfileLiftHighlight | null;
}

function classifyPost(item: FeedItem): { isLift: boolean; isRun: boolean } {
  const { distance, totalVolume } = item.activity ?? {};
  const hasDist = typeof distance === "number" && distance > 0;
  const hasVol = typeof totalVolume === "number" && totalVolume > 0;
  const isRun = item.type === "run" || hasDist;
  const isLift = item.type === "workout" || hasVol;
  return { isLift, isRun };
}

/**
 * Determine an athlete's visible sport mix strictly from shared posts so
 * private sessions never influence public profile chrome.
 */
export function profileSportIdentity(
  items: readonly FeedItem[]
): ProfileSportIdentity {
  let hasLift = false;
  let hasRun = false;
  for (const item of items) {
    const { isLift, isRun } = classifyPost(item);
    if (isLift) hasLift = true;
    if (isRun) hasRun = true;
    if (hasLift && hasRun) return "hybrid";
  }
  if (hasLift) return "lifting";
  if (hasRun) return "running";
  return "none";
}

/**
 * Share of lifting vs running sessions shared since local Monday.
 */
export function profileHybridWeekSplit(
  items: readonly FeedItem[],
  now: Date = new Date()
): ProfileWeekSplit {
  const from = startOfLocalWeek(now).getTime();
  let liftCount = 0;
  let runCount = 0;
  for (const item of items) {
    if (createdAtMs(item.createdAt) < from) continue;
    const { isLift, isRun } = classifyPost(item);
    if (isLift) liftCount += 1;
    if (isRun) runCount += 1;
  }
  const total = liftCount + runCount;
  if (total === 0) return { liftCount: 0, runCount: 0, liftPct: 0, runPct: 0 };
  const liftPct = Math.round((liftCount / total) * 100);
  return {
    liftCount,
    runCount,
    liftPct,
    runPct: 100 - liftPct,
  };
}

/**
 * Compact N-week Monday-anchored hybrid activity dot grid built strictly from
 * the shared posts loaded for the profile (zero extra Firestore reads).
 */
export function profileSharedDotMatrix(
  items: readonly FeedItem[],
  now: Date = new Date(),
  weekCount = 12
): ProfileDotMatrix {
  const todayKey = localDateString(now);
  const currentMonday = startOfLocalWeek(now);
  const firstMonday = addLocalDays(currentMonday, -(weekCount - 1) * 7);
  const firstMondayKey = localDateString(firstMonday);

  const byDay = new Map<string, { lift: boolean; run: boolean }>();
  for (const item of items) {
    const ms = createdAtMs(item.createdAt);
    if (!Number.isFinite(ms) || ms <= 0) continue;
    const key = localDateString(new Date(ms));
    if (key < firstMondayKey || key > todayKey) continue;
    const { isLift, isRun } = classifyPost(item);
    if (!isLift && !isRun) continue;
    const cur = byDay.get(key) ?? { lift: false, run: false };
    if (isLift) cur.lift = true;
    if (isRun) cur.run = true;
    byDay.set(key, cur);
  }

  const weeks: ProfileDotCell[][] = [];
  let activeDays = 0;
  let hasLift = false;
  let hasRun = false;

  for (let w = 0; w < weekCount; w++) {
    const col: ProfileDotCell[] = [];
    for (let d = 0; d < 7; d++) {
      const date = addLocalDays(firstMonday, w * 7 + d);
      const dateKey = localDateString(date);
      const inFuture = dateKey > todayKey;
      const entry = inFuture ? undefined : byDay.get(dateKey);
      let kind: ProfileDotKind = "none";
      if (entry?.lift && entry?.run) kind = "both";
      else if (entry?.lift) kind = "lift";
      else if (entry?.run) kind = "run";
      if (kind !== "none") {
        activeDays += 1;
        if (entry?.lift) hasLift = true;
        if (entry?.run) hasRun = true;
      }
      col.push({ dateKey, kind, inFuture });
    }
    weeks.push(col);
  }

  return { weeks, activeDays, hasLift, hasRun };
}

/**
 * Standout recent shared run and shared lift for the Athlete Dossier's
 * 2-up highlights row.
 */
export function profileSharedHighlights(
  items: readonly FeedItem[]
): ProfileHighlights {
  let bestRun: ProfileRunHighlight | null = null;
  let bestLift: ProfileLiftHighlight | null = null;

  for (const item of items) {
    const act = item.activity;
    if (!act) continue;

    if (
      item.type === "run" &&
      typeof act.distance === "number" &&
      act.distance > 0
    ) {
      const hasPr = (act.prCount ?? 0) > 0;
      const avgPaceSecPerKm =
        typeof act.avgPace === "number" && act.avgPace > 0
          ? act.avgPace
          : undefined;
      if (
        !bestRun ||
        act.distance > bestRun.distanceM ||
        (act.distance === bestRun.distanceM && hasPr && !bestRun.hasPr)
      ) {
        bestRun = {
          postId: item.id,
          distanceM: act.distance,
          avgPaceSecPerKm,
          hasPr,
        };
      }
    }

    if (
      item.type === "workout" &&
      typeof act.totalVolume === "number" &&
      act.totalVolume > 0
    ) {
      const prCount = act.prCount ?? 0;
      if (
        !bestLift ||
        (prCount > 0 && bestLift.prCount === 0) ||
        (Boolean(prCount) === Boolean(bestLift.prCount) &&
          act.totalVolume > bestLift.volumeKg)
      ) {
        bestLift = {
          postId: item.id,
          volumeKg: act.totalVolume,
          prCount,
          title:
            typeof act.workoutName === "string" ? act.workoutName : undefined,
        };
      }
    }
  }

  return { run: bestRun, lift: bestLift };
}
