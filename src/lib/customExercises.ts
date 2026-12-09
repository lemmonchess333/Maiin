/**
 * User-created custom exercises — uid-scoped device registry wired into
 * `getExerciseById` so custom lifts automatically inherit Tropos's plate
 * calculator, equipment load steps, bodyweight rules, muscle heat map,
 * Muscle Replay, and PR tracking with zero extra Firestore reads.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { readString, writeString } from "@/lib/localStore";
import {
  registerCustomExerciseLookup,
  type Exercise,
} from "@/lib/exercises";

export const CUSTOM_EXERCISE_CATEGORIES = [
  "Chest",
  "Back",
  "Shoulders",
  "Biceps",
  "Triceps",
  "Legs",
  "Core",
  "Full Body",
] as const;

export type CustomExerciseCategory =
  (typeof CUSTOM_EXERCISE_CATEGORIES)[number];

export const CUSTOM_EXERCISE_EQUIPMENT = [
  "Barbell",
  "Dumbbells",
  "Machine",
  "Cable Machine",
  "Bodyweight",
  "Kettlebell",
] as const;

export type CustomExerciseEquipment =
  (typeof CUSTOM_EXERCISE_EQUIPMENT)[number];

export const CATEGORY_DEFAULT_MUSCLE: Record<CustomExerciseCategory, string> = {
  Chest: "Pectorals",
  Back: "Lats & Upper Back",
  Shoulders: "Deltoids",
  Biceps: "Biceps",
  Triceps: "Triceps",
  Legs: "Quadriceps & Glutes",
  Core: "Abdominals",
  "Full Body": "Full Body",
};

export interface CustomExerciseInput {
  name: string;
  category: CustomExerciseCategory;
  equipment: CustomExerciseEquipment;
  mechanic?: "compound" | "isolation";
  muscleGroup?: string;
  tip?: string;
}

export interface CustomExercise extends Exercise {
  custom: true;
  createdAtMs: number;
}

const STORAGE_KEY_BASE = "tropos.lifting.customExercises";
const MAX_CUSTOM_EXERCISES = 80;
export const CUSTOM_EXERCISE_NAME_MAX = 60;
export const CUSTOM_EXERCISE_TIP_MAX = 160;

export function customExercisesStorageKey(
  uid: string | null | undefined
): string {
  return `${uid || "anon"}:${STORAGE_KEY_BASE}`;
}

export function isCustomExerciseId(id: string | undefined): boolean {
  return Boolean(id && id.startsWith("custom-"));
}

function slugifyName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug || "lift";
}

function isValidCategory(v: unknown): v is CustomExerciseCategory {
  return (
    typeof v === "string" &&
    (CUSTOM_EXERCISE_CATEGORIES as readonly string[]).includes(v)
  );
}

function isValidEquipment(v: unknown): v is CustomExerciseEquipment {
  return (
    typeof v === "string" &&
    (CUSTOM_EXERCISE_EQUIPMENT as readonly string[]).includes(v)
  );
}

export function readCustomExercises(
  uid: string | null | undefined
): CustomExercise[] {
  const raw = readString(customExercisesStorageKey(uid));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is CustomExercise =>
          Boolean(entry) &&
          typeof entry === "object" &&
          typeof (entry as CustomExercise).id === "string" &&
          isCustomExerciseId((entry as CustomExercise).id) &&
          typeof (entry as CustomExercise).name === "string" &&
          (entry as CustomExercise).name.trim().length > 0 &&
          isValidCategory((entry as CustomExercise).category) &&
          isValidEquipment((entry as CustomExercise).equipment)
      )
      .slice(0, MAX_CUSTOM_EXERCISES)
      .map((entry) => ({
        id: entry.id,
        name: entry.name.trim().slice(0, CUSTOM_EXERCISE_NAME_MAX),
        category: entry.category,
        muscleGroup:
          typeof entry.muscleGroup === "string" && entry.muscleGroup.trim()
            ? entry.muscleGroup.trim()
            : CATEGORY_DEFAULT_MUSCLE[entry.category as CustomExerciseCategory],
        equipment: entry.equipment,
        caloriesPerMinute:
          typeof entry.caloriesPerMinute === "number" &&
          Number.isFinite(entry.caloriesPerMinute) &&
          entry.caloriesPerMinute > 0
            ? entry.caloriesPerMinute
            : entry.mechanic === "isolation"
              ? 4.5
              : 6.5,
        ...(entry.mechanic === "isolation"
          ? { mechanic: "isolation" as const }
          : {}),
        ...(typeof entry.tip === "string" && entry.tip.trim()
          ? { tip: entry.tip.trim().slice(0, CUSTOM_EXERCISE_TIP_MAX) }
          : {}),
        custom: true as const,
        createdAtMs:
          typeof entry.createdAtMs === "number" &&
          Number.isFinite(entry.createdAtMs)
            ? entry.createdAtMs
            : 0,
      }));
  } catch {
    return [];
  }
}

// Per-uid in-memory cache + listeners so any mounted component reacts
// immediately when a custom exercise is created, edited, or deleted.
const cacheByUid = new Map<string, CustomExercise[]>();
const listeners = new Set<() => void>();
let activeLookupUid: string | null = null;

function notifyAll(): void {
  listeners.forEach((fn) => fn());
}

function syncLookupFor(uidKey: string, list: CustomExercise[]): void {
  cacheByUid.set(uidKey, list);
  activeLookupUid = uidKey;
  if (list.length === 0) {
    registerCustomExerciseLookup(null);
    return;
  }
  const byId = new Map<string, Exercise>(list.map((ex) => [ex.id, ex]));
  registerCustomExerciseLookup((id) => byId.get(id));
}

function loadList(uid: string | null | undefined): CustomExercise[] {
  const key = uid || "anon";
  const cached = cacheByUid.get(key);
  if (cached) {
    if (activeLookupUid !== key) syncLookupFor(key, cached);
    return cached;
  }
  const list = readCustomExercises(key);
  syncLookupFor(key, list);
  return list;
}

function saveList(
  uid: string | null | undefined,
  next: CustomExercise[]
): CustomExercise[] {
  const uidKey = uid || "anon";
  const bounded = next.slice(0, MAX_CUSTOM_EXERCISES);
  writeString(customExercisesStorageKey(uidKey), JSON.stringify(bounded));
  syncLookupFor(uidKey, bounded);
  notifyAll();
  return bounded;
}

export function createCustomExercise(
  uid: string | null | undefined,
  input: CustomExerciseInput
): CustomExercise | null {
  const cleanName = input.name.trim().slice(0, CUSTOM_EXERCISE_NAME_MAX);
  if (!cleanName) return null;
  const current = loadList(uid);
  const dup = current.find(
    (ex) => ex.name.toLowerCase() === cleanName.toLowerCase()
  );
  if (dup) return null;

  const isIso = input.mechanic === "isolation";
  const cleanTip = input.tip?.trim().slice(0, CUSTOM_EXERCISE_TIP_MAX);
  const created: CustomExercise = {
    id: `custom-${slugifyName(cleanName)}-${Date.now().toString(36)}`,
    name: cleanName,
    category: input.category,
    muscleGroup:
      input.muscleGroup?.trim() || CATEGORY_DEFAULT_MUSCLE[input.category],
    equipment: input.equipment,
    caloriesPerMinute: isIso ? 4.5 : 6.5,
    ...(isIso ? { mechanic: "isolation" as const } : {}),
    ...(cleanTip ? { tip: cleanTip } : {}),
    custom: true,
    createdAtMs: Date.now(),
  };

  saveList(uid, [created, ...current]);
  return created;
}

export function updateCustomExercise(
  uid: string | null | undefined,
  id: string,
  input: CustomExerciseInput
): CustomExercise | null {
  const cleanName = input.name.trim().slice(0, CUSTOM_EXERCISE_NAME_MAX);
  if (!cleanName) return null;
  const current = loadList(uid);
  const target = current.find((ex) => ex.id === id);
  if (!target) return null;
  const dup = current.find(
    (ex) => ex.id !== id && ex.name.toLowerCase() === cleanName.toLowerCase()
  );
  if (dup) return null;

  const isIso = input.mechanic === "isolation";
  const cleanTip = input.tip?.trim().slice(0, CUSTOM_EXERCISE_TIP_MAX);
  const updated: CustomExercise = {
    id: target.id,
    name: cleanName,
    category: input.category,
    muscleGroup:
      input.muscleGroup?.trim() || CATEGORY_DEFAULT_MUSCLE[input.category],
    equipment: input.equipment,
    caloriesPerMinute: isIso ? 4.5 : 6.5,
    ...(isIso ? { mechanic: "isolation" as const } : {}),
    ...(cleanTip ? { tip: cleanTip } : {}),
    custom: true,
    createdAtMs: target.createdAtMs,
  };

  saveList(
    uid,
    current.map((ex) => (ex.id === id ? updated : ex))
  );
  return updated;
}

export function deleteCustomExercise(
  uid: string | null | undefined,
  id: string
): void {
  const current = loadList(uid);
  if (!current.some((ex) => ex.id === id)) return;
  saveList(
    uid,
    current.filter((ex) => ex.id !== id)
  );
}

/** Clear in-memory cache (used by tests between runs). */
export function resetCustomExercisesCache(): void {
  cacheByUid.clear();
  activeLookupUid = null;
  registerCustomExerciseLookup(null);
}

export function useCustomExercises(uid: string | null | undefined) {
  const uidKey = uid || "anon";
  const subscribe = useCallback((listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  const getSnapshot = useCallback(() => loadList(uidKey), [uidKey]);

  const exercises = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    syncLookupFor(uidKey, exercises);
  }, [uidKey, exercises]);

  const create = useCallback(
    (input: CustomExerciseInput) => createCustomExercise(uidKey, input),
    [uidKey]
  );
  const update = useCallback(
    (id: string, input: CustomExerciseInput) =>
      updateCustomExercise(uidKey, id, input),
    [uidKey]
  );
  const remove = useCallback(
    (id: string) => deleteCustomExercise(uidKey, id),
    [uidKey]
  );

  return { exercises, create, update, remove };
}
