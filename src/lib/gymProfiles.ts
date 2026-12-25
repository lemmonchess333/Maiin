/**
 * Switchable Gym & Travel Equipment Profiles + non-destructive "Train here
 * today" session adaptation powered by Tropos's own injury-aware
 * `applyEquipmentFilterToWorkouts` engine.
 */
import { readString, writeString } from "@/lib/localStore";
import {
  applyEquipmentFilterToWorkouts,
  pullsIn,
} from "@/features/program/matchTemplate";
import { represcribeSwapped } from "@/features/program/represcribe";
import type { PullUps } from "@/features/program/programLabels";
import type { StartingLoadContext } from "@/features/program/startingLoads";
import type {
  Equipment,
  Experience,
  PrimaryGoal,
  WorkoutDay,
} from "@/features/program/programTypes";
import type { LiftUnit } from "@/lib/liftLoad";

export interface GymProfile {
  id: string;
  name: string;
  summary: string;
  equipment: Equipment;
  barbellAtHome: boolean;
  pullUpBar: boolean;
  builtIn?: boolean;
}

export const BUILT_IN_GYM_PROFILES: readonly GymProfile[] = [
  {
    id: "commercial-gym",
    name: "Commercial gym",
    summary: "Barbells, cables, machines & dumbbells",
    equipment: "full_gym",
    barbellAtHome: true,
    pullUpBar: true,
    builtIn: true,
  },
  {
    id: "home-gym",
    name: "Home gym",
    summary: "Dumbbells, kettlebells & pull-up bar",
    equipment: "home_gym",
    barbellAtHome: false,
    pullUpBar: true,
    builtIn: true,
  },
  {
    id: "home-barbell",
    name: "Home barbell & rack",
    summary: "Barbell, rack, dumbbells & pull-up bar",
    equipment: "home_gym",
    barbellAtHome: true,
    pullUpBar: true,
    builtIn: true,
  },
  {
    id: "hotel-dumbbells",
    name: "Hotel / dumbbells",
    summary: "Dumbbells & bench only",
    equipment: "minimal",
    barbellAtHome: false,
    pullUpBar: false,
    builtIn: true,
  },
  {
    id: "travel-bodyweight",
    name: "Travel / bodyweight",
    summary: "Floor & bodyweight only",
    equipment: "no_equipment",
    barbellAtHome: false,
    pullUpBar: false,
    builtIn: true,
  },
];

const STORAGE_KEY_BASE = "tropos.lifting.gymProfiles";
const MAX_CUSTOM_PROFILES = 12;

export function gymProfilesStorageKey(uid: string | null | undefined): string {
  return `${uid || "anon"}:${STORAGE_KEY_BASE}`;
}

function validEquipment(v: unknown): v is Equipment {
  return (
    v === "full_gym" ||
    v === "home_gym" ||
    v === "minimal" ||
    v === "no_equipment"
  );
}

export function summariseGymKit(
  equipment: Equipment,
  barbellAtHome: boolean,
  pullUpBar: boolean
): string {
  if (equipment === "full_gym") return "Barbells, cables, machines & dumbbells";
  if (equipment === "no_equipment") {
    return pullUpBar
      ? "Bodyweight & doorway pull-up bar"
      : "Floor & bodyweight only";
  }
  const bits: string[] =
    equipment === "home_gym" ? ["Dumbbells", "kettlebells"] : ["Dumbbells"];
  if (barbellAtHome) bits.unshift("Barbell & rack");
  if (pullUpBar) bits.push("pull-up bar");
  return bits.join(", ");
}

export function readCustomGymProfiles(
  uid: string | null | undefined
): GymProfile[] {
  const raw = readString(gymProfilesStorageKey(uid));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is GymProfile =>
          Boolean(entry) &&
          typeof entry === "object" &&
          typeof (entry as GymProfile).id === "string" &&
          typeof (entry as GymProfile).name === "string" &&
          (entry as GymProfile).name.trim().length > 0 &&
          validEquipment((entry as GymProfile).equipment)
      )
      .slice(0, MAX_CUSTOM_PROFILES)
      .map((entry) => ({
        id: entry.id,
        name: entry.name.trim().slice(0, 40),
        equipment: entry.equipment,
        barbellAtHome: Boolean(entry.barbellAtHome),
        pullUpBar: Boolean(entry.pullUpBar),
        summary: summariseGymKit(
          entry.equipment,
          Boolean(entry.barbellAtHome),
          Boolean(entry.pullUpBar)
        ),
      }));
  } catch {
    return [];
  }
}

export function writeCustomGymProfiles(
  uid: string | null | undefined,
  profiles: readonly GymProfile[]
): void {
  writeString(
    gymProfilesStorageKey(uid),
    JSON.stringify(profiles.slice(0, MAX_CUSTOM_PROFILES))
  );
}

export function addCustomGymProfile(
  uid: string | null | undefined,
  input: {
    name: string;
    equipment: Equipment;
    barbellAtHome: boolean;
    pullUpBar: boolean;
  }
): GymProfile[] {
  const clean = input.name.trim().slice(0, 40);
  const existing = readCustomGymProfiles(uid);
  if (!clean || existing.length >= MAX_CUSTOM_PROFILES) return existing;
  const effectiveBarbell =
    input.equipment === "full_gym"
      ? true
      : input.equipment === "no_equipment"
        ? false
        : input.barbellAtHome;
  const effectivePullUpBar =
    input.equipment === "full_gym" ? true : input.pullUpBar;
  const created: GymProfile = {
    id: `gym-${clean.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`,
    name: clean,
    equipment: input.equipment,
    barbellAtHome: effectiveBarbell,
    pullUpBar: effectivePullUpBar,
    summary: summariseGymKit(
      input.equipment,
      effectiveBarbell,
      effectivePullUpBar
    ),
  };
  const next = [created, ...existing];
  writeCustomGymProfiles(uid, next);
  return next;
}

export function removeCustomGymProfile(
  uid: string | null | undefined,
  id: string
): GymProfile[] {
  const next = readCustomGymProfiles(uid).filter((p) => p.id !== id);
  writeCustomGymProfiles(uid, next);
  return next;
}

export function getAllGymProfiles(
  uid: string | null | undefined
): GymProfile[] {
  return [...readCustomGymProfiles(uid), ...BUILT_IN_GYM_PROFILES];
}

export function matchingGymProfileId(
  profiles: readonly GymProfile[],
  equipment: Equipment | undefined,
  barbellAtHome: boolean | undefined,
  pullUpBar: boolean | undefined
): string | null {
  const eq = equipment ?? "full_gym";
  if (eq === "full_gym") {
    return profiles.find((p) => p.equipment === "full_gym")?.id ?? null;
  }
  const exact = profiles.find(
    (p) =>
      p.equipment === eq &&
      p.barbellAtHome === Boolean(barbellAtHome) &&
      p.pullUpBar === Boolean(pullUpBar)
  );
  if (exact) return exact.id;
  return profiles.find((p) => p.equipment === eq)?.id ?? null;
}

export interface GymAdaptationSwap {
  fromName: string;
  toName: string;
}

export interface GymSessionAdaptation {
  adaptedDay: WorkoutDay;
  swaps: GymAdaptationSwap[];
  changedCount: number;
}

export interface GymAdaptationOptions {
  primaryGoal?: PrimaryGoal;
  loadContext?: StartingLoadContext;
  loadUnit?: LiftUnit;
  smallPlates?: boolean;
  /** How many pull-ups they can do (H5), so another gym's day doesn't bring
   *  one in for someone who can't. */
  pullUps?: PullUps;
}

/**
 * Non-destructively adapts a single workout day for a chosen GymProfile using
 * Tropos's injury-aware equipment substitution engine and re-prescribes swapped
 * lifts to match their new role/safety floors and starting load context.
 * Leaves the stored programme untouched and returns an exact list of swapped
 * exercises for preview.
 */
export function adaptWorkoutDayForGymProfile(
  day: WorkoutDay,
  gymProfile: GymProfile,
  injuries: readonly string[] = [],
  experience?: Experience,
  options: GymAdaptationOptions = {}
): GymSessionAdaptation {
  const [filtered] = applyEquipmentFilterToWorkouts(
    [day],
    gymProfile.equipment,
    injuries,
    experience,
    options.loadContext,
    gymProfile.barbellAtHome,
    gymProfile.pullUpBar,
    { pullUps: options.pullUps, theirs: pullsIn([day]) }
  );

  const unit = options.loadUnit ?? options.loadContext?.unit ?? "kg";
  const [represcribed] = filtered
    ? represcribeSwapped(
        [day],
        [filtered],
        options.primaryGoal ?? "general",
        experience,
        unit,
        injuries,
        options.smallPlates === true
      )
    : [day];

  const adaptedDay = represcribed ?? filtered ?? day;
  const swaps: GymAdaptationSwap[] = [];
  for (let i = 0; i < day.exercises.length; i++) {
    const orig = day.exercises[i];
    const next = adaptedDay.exercises[i];
    if (orig && next && orig.exerciseId !== next.exerciseId) {
      swaps.push({ fromName: orig.name, toName: next.name });
    }
  }

  return {
    adaptedDay,
    swaps,
    changedCount: swaps.length,
  };
}
