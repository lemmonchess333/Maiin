/**
 * The exercises a person makes themselves, kept in their account
 * (`users/{uid}/customExercises/{id}`, `accountList.ts`) and known to
 * `getExerciseById`, so one takes the plate calculator, the load steps of
 * its kit, the bodyweight rules, the muscle map and bests as a built-in lift
 * does. A workout names one by its id, so the id never changes.
 */
import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  collection,
  orderBy,
  query,
  type DocumentData,
} from "firebase/firestore";
import { accountList, useAccountList } from "@/lib/accountList";
import { registerCustomExerciseLookup, type Exercise } from "@/lib/exercises";
import { db } from "@/lib/firebase";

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

/** One more is refused. Two phones that each kept their own list can come to
 *  more between them, and every one of those is kept. */
export const CUSTOM_EXERCISES_MAX = 80;
export const CUSTOM_EXERCISE_NAME_MAX = 60;
export const CUSTOM_EXERCISE_TIP_MAX = 160;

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

const isNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

/** An exercise from its document, or null when it cannot be used. */
export function parseCustomExercise(
  id: string,
  data: DocumentData
): CustomExercise | null {
  const { name, category, equipment, muscleGroup, tip } = data;
  if (!isCustomExerciseId(id)) return null;
  if (typeof name !== "string" || !name.trim()) return null;
  if (!isValidCategory(category) || !isValidEquipment(equipment)) return null;
  const isolation = data.mechanic === "isolation";
  return {
    id,
    name: name.trim().slice(0, CUSTOM_EXERCISE_NAME_MAX),
    category,
    muscleGroup:
      typeof muscleGroup === "string" && muscleGroup.trim()
        ? muscleGroup.trim().slice(0, CUSTOM_EXERCISE_NAME_MAX)
        : CATEGORY_DEFAULT_MUSCLE[category],
    equipment,
    caloriesPerMinute:
      isNumber(data.caloriesPerMinute) &&
      data.caloriesPerMinute > 0 &&
      data.caloriesPerMinute <= 50
        ? data.caloriesPerMinute
        : isolation
          ? 4.5
          : 6.5,
    ...(isolation ? { mechanic: "isolation" as const } : {}),
    ...(typeof tip === "string" && tip.trim()
      ? { tip: tip.trim().slice(0, CUSTOM_EXERCISE_TIP_MAX) }
      : {}),
    custom: true,
    createdAtMs: isNumber(data.createdAtMs) ? Math.max(0, data.createdAtMs) : 0,
  };
}

export const customExerciseList = accountList<CustomExercise>({
  name: "customExercises",
  folder: (uid) => collection(db, "users", uid, "customExercises"),
  newest: (folder) => query(folder, orderBy("createdAtMs", "desc")),
  parse: parseCustomExercise,
  // `custom` says which list it came from, not something about the lift.
  fields: ({ id: _id, custom: _custom, ...fields }) => fields,
  newestFirst: (a, b) =>
    b.createdAtMs - a.createdAtMs || a.id.localeCompare(b.id),
  phoneKey: "tropos.lifting.customExercises",
});

/** The list `getExerciseById` is answering from. */
let known: CustomExercise[] | null = null;

/** The person's exercises, with `getExerciseById` told of them first: a
 *  screen that reads the list can name what is in it in the same frame. */
export function readCustomExercises(uid: string): CustomExercise[] {
  const exercises = customExerciseList.read(uid);
  if (exercises !== known) {
    known = exercises;
    const byId = new Map<string, Exercise>(exercises.map((ex) => [ex.id, ex]));
    registerCustomExerciseLookup((id) => byId.get(id));
  }
  return exercises;
}

/** Saved, and known to `getExerciseById` before the tap that made it ends. */
function keep(uid: string, exercise: CustomExercise): CustomExercise | null {
  const saved = customExerciseList.put(uid, exercise);
  readCustomExercises(uid);
  return saved ? exercise : null;
}

/** Null when it has no name, a name already taken, or no room. */
export function createCustomExercise(
  uid: string,
  input: CustomExerciseInput
): CustomExercise | null {
  const cleanName = input.name.trim().slice(0, CUSTOM_EXERCISE_NAME_MAX);
  if (!cleanName) return null;
  const current = readCustomExercises(uid);
  if (current.length >= CUSTOM_EXERCISES_MAX) return null;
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

  return keep(uid, created);
}

export function updateCustomExercise(
  uid: string,
  id: string,
  input: CustomExerciseInput
): CustomExercise | null {
  const cleanName = input.name.trim().slice(0, CUSTOM_EXERCISE_NAME_MAX);
  if (!cleanName) return null;
  const current = readCustomExercises(uid);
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

  return keep(uid, updated);
}

/** Taken off the list. Workouts done with it keep its name. */
export function deleteCustomExercise(uid: string, id: string): void {
  customExerciseList.remove(uid, id);
  readCustomExercises(uid);
}

/** The person's exercises, kept live, and known to `getExerciseById` from
 *  the first frame. */
export function useCustomExercises(uid: string | null | undefined) {
  const exercises = useAccountList(
    customExerciseList,
    uid,
    readCustomExercises
  );

  const create = useCallback(
    (input: CustomExerciseInput) =>
      uid ? createCustomExercise(uid, input) : null,
    [uid]
  );
  const update = useCallback(
    (id: string, input: CustomExerciseInput) =>
      uid ? updateCustomExercise(uid, id, input) : null,
    [uid]
  );
  const remove = useCallback(
    (id: string) => {
      if (uid) deleteCustomExercise(uid, id);
    },
    [uid]
  );

  return { exercises, create, update, remove };
}

/**
 * `rows`, handed out anew when the person's own exercises change.
 *
 * Screens work out muscles, kit and bests from the exercises their workouts
 * name, and remember the answer by the workouts. On a new phone the workouts
 * can land first, and the answer that knew nothing of a lift would stand.
 */
export function useRowsNamingExercises<T>(
  uid: string | null | undefined,
  rows: T[]
): T[] {
  const watch = useCallback(
    (reader: () => void) =>
      uid ? customExerciseList.watch(uid, reader) : () => undefined,
    [uid]
  );
  const read = useCallback(
    () => (uid ? readCustomExercises(uid) : null),
    [uid]
  );
  const exercises = useSyncExternalStore(watch, read, read);
  return useMemo(
    () => (exercises && exercises.length > 0 ? [...rows] : rows),
    [rows, exercises]
  );
}
