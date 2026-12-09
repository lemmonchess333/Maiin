/**
 * Smart Shoe Rotation Roles & Auto-Selection by Run Type
 * (Strava / Garmin Connect / Runalyze pattern).
 *
 * Lets runners tag each active shoe in their rotation (Daily trainer, Speed &
 * tempo, Race day, Trail, Recovery) and automatically recommends the right pair
 * for today's run type without changing the Firestore `shoes` schema.
 */
import { useCallback, useSyncExternalStore } from "react";
import { readString, writeString } from "@/lib/localStore";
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

export type ShoeRoleMap = Record<string, ShoeRole>;

const STORAGE_KEY_BASE = "tropos.running.shoeRoles";

export function shoeRolesStorageKey(uid: string | null | undefined): string {
  return `${uid || "anon"}:${STORAGE_KEY_BASE}`;
}

function isShoeRole(v: unknown): v is ShoeRole {
  return (
    typeof v === "string" && (SHOE_ROLES as readonly string[]).includes(v)
  );
}

export function readShoeRoles(uid: string | null | undefined): ShoeRoleMap {
  const raw = readString(shoeRolesStorageKey(uid));
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: ShoeRoleMap = {};
    for (const [shoeId, role] of Object.entries(
      parsed as Record<string, unknown>
    )) {
      if (shoeId && isShoeRole(role)) out[shoeId] = role;
    }
    return out;
  } catch {
    return {};
  }
}

const cacheByUid = new Map<string, ShoeRoleMap>();
const listeners = new Set<() => void>();

function notifyAll(): void {
  listeners.forEach((fn) => fn());
}

function loadMap(uid: string | null | undefined): ShoeRoleMap {
  const uidKey = uid || "anon";
  const cached = cacheByUid.get(uidKey);
  if (cached) return cached;
  const loaded = readShoeRoles(uidKey);
  cacheByUid.set(uidKey, loaded);
  return loaded;
}

export function setShoeRole(
  uid: string | null | undefined,
  shoeId: string,
  role: ShoeRole | null
): ShoeRoleMap {
  const uidKey = uid || "anon";
  const next: ShoeRoleMap = { ...loadMap(uidKey) };
  if (!role) {
    delete next[shoeId];
  } else {
    next[shoeId] = role;
  }
  writeString(shoeRolesStorageKey(uidKey), JSON.stringify(next));
  cacheByUid.set(uidKey, next);
  notifyAll();
  return next;
}

export function resetShoeRolesCache(): void {
  cacheByUid.clear();
}

export function useShoeRoles(uid: string | null | undefined) {
  const uidKey = uid || "anon";
  const subscribe = useCallback((listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  const getSnapshot = useCallback(() => loadMap(uidKey), [uidKey]);
  const roles = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const assignRole = useCallback(
    (shoeId: string, role: ShoeRole | null) => setShoeRole(uidKey, shoeId, role),
    [uidKey]
  );

  return { roles, assignRole };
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
  T extends { id: string; retired?: boolean; isDefault?: boolean },
>(
  shoes: readonly T[],
  defaultShoe: T | null,
  roles: ShoeRoleMap,
  activityType?: ActivityType | null
): ShoeRotationMatch | null {
  const active = shoes.filter((s) => !s.retired);
  if (active.length === 0) return null;

  if (activityType) {
    const priorities = ACTIVITY_ROLE_PRIORITY[activityType] ?? [];
    for (const wanted of priorities) {
      const match = active.find((s) => roles[s.id] === wanted);
      if (match) {
        return { shoeId: match.id, matchedRole: wanted };
      }
    }
  }

  const fallback =
    defaultShoe && !defaultShoe.retired ? defaultShoe : active[0];
  return fallback ? { shoeId: fallback.id, matchedRole: null } : null;
}
