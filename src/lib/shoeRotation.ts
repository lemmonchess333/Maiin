/**
 * Smart Shoe Rotation Roles & Auto-Selection by Run Type
 * (Strava / Garmin Connect / Runalyze pattern).
 *
 * Lets runners tag each active shoe in their rotation (Daily trainer, Speed &
 * tempo, Race day, Trail, Recovery) and automatically recommends the right pair
 * for today's run type.
 *
 * A pair's role is `role` on its document (`users/{uid}/shoes/{shoeId}`). No
 * field is a pair never given one; null is a role taken off, kept so another
 * phone's old one cannot come back in its place (`phoneListsCopyUp.ts`).
 */
import type { ActivityType } from "@/types/run";

export const SHOE_ROLES = [
  "daily",
  "tempo",
  "race",
  "trail",
  "recovery",
] as const;

export type ShoeRole = (typeof SHOE_ROLES)[number];

export const SHOE_ROLE_LABEL: Record<ShoeRole, string> = {
  daily: "Daily trainer",
  tempo: "Speed & tempo",
  race: "Race day",
  trail: "Trail",
  recovery: "Recovery",
};

export const SHOE_ROLE_SHORT: Record<ShoeRole, string> = {
  daily: "Daily",
  tempo: "Tempo",
  race: "Race",
  trail: "Trail",
  recovery: "Recovery",
};

export function isShoeRole(v: unknown): v is ShoeRole {
  return typeof v === "string" && (SHOE_ROLES as readonly string[]).includes(v);
}

/** Ordered role preferences per run activity type. */
const ACTIVITY_ROLE_PRIORITY: Record<ActivityType, readonly ShoeRole[]> = {
  race: ["race", "tempo", "daily"],
  intervals: ["tempo", "race", "daily"],
  tempo: ["tempo", "race", "daily"],
  easy: ["recovery", "daily"],
  long: ["daily", "recovery"],
  freerun: ["daily", "recovery"],
  guided: ["daily", "tempo"],
  manual: ["daily"],
};

export interface ShoeRotationMatch {
  shoeId: string;
  matchedRole: ShoeRole | null;
}

/**
 * Resolve the best active shoe for a run's activity type.
 * Prefers a shoe tagged for the session's role (never picking retired shoes),
 * falling back cleanly to the user's default shoe.
 */
export function recommendedShoeForActivity<
  T extends {
    id: string;
    retired?: boolean;
    isDefault?: boolean;
    role?: ShoeRole | null;
  },
>(
  shoes: readonly T[],
  defaultShoe: T | null,
  activityType?: ActivityType | null
): ShoeRotationMatch | null {
  const active = shoes.filter((s) => !s.retired);
  if (active.length === 0) return null;

  if (activityType) {
    const priorities = ACTIVITY_ROLE_PRIORITY[activityType] ?? [];
    for (const wanted of priorities) {
      const match = active.find((s) => s.role === wanted);
      if (match) {
        return { shoeId: match.id, matchedRole: wanted };
      }
    }
  }

  const fallback =
    defaultShoe && !defaultShoe.retired ? defaultShoe : active[0];
  return fallback ? { shoeId: fallback.id, matchedRole: null } : null;
}
