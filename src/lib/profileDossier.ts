import type { FeedItem } from "@/hooks/useSocialFeed";
import { postKind } from "@/lib/sharedWeeks";

export type ProfileSportIdentity = "hybrid" | "lifting" | "running" | "none";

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
    const kind = postKind(item);
    if (kind === "both") return "hybrid";
    if (kind === "lift") hasLift = true;
    if (kind === "run") hasRun = true;
    if (hasLift && hasRun) return "hybrid";
  }
  if (hasLift) return "lifting";
  if (hasRun) return "running";
  return "none";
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
