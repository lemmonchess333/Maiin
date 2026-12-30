/**
 * The Tropos backup file: which records it holds, and the shape both ends
 * agree on (`exportBackupJson` writes it, `importBackupJson` reads it).
 *
 * Each record is its document, whole, with the id it is saved under, so a
 * restore puts it back where it was: a session that is still in the account
 * is met and left alone, and one that comes back is the same document to
 * the server, which counts a session once by its id.
 */
import { Timestamp, type DocumentData } from "firebase/firestore";
import type { AccountList } from "@/lib/accountList";
import { crossTrainingList } from "@/lib/crossTraining";
import { customExerciseList } from "@/lib/customExercises";
import { customIntervalList } from "@/lib/customIntervals";
import { isActiveMealDoc } from "@/lib/mealTotals";
import { parseCheckin } from "@/lib/momentumCheckin";
import { isRunDateKey } from "@/lib/runExecutionEvidence";
import {
  isExternalRoutineSource,
  redactExternalRoutineExercises,
} from "@/lib/savedRoutineWatch";
import { parseSavedRun } from "@/lib/savedRuns";
import { parseSavedWorkout } from "@/lib/savedWorkouts";
import { isShoeRole } from "@/lib/shoeRotation";

export const BACKUP_VERSION = 2;
/** About 1,800 runs with their routes, and everything else beside them. */
export const MAX_BACKUP_BYTES = 150 * 1024 * 1024;

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isName = (value: unknown) =>
  typeof value === "string" && value.trim() !== "";

export interface BackupKind {
  /** The collection under `users/{uid}`, and the file's name for it. */
  collection: string;
  /** Fields that only mean something where the record is now: a receipt to
   *  undo an edit by, the post it was shared as. */
  drops?: readonly string[];
  /** Taken out by the person and still stored. Not part of a backup, and a
   *  restore brings it back. */
  removed?: (data: DocumentData) => boolean;
  /** The record as the file holds it. */
  pack?: (data: DocumentData, uid: string) => DocumentData;
  /** The record as `uid` gets it back; `here` is what they have already. */
  unpack?: (
    data: DocumentData,
    uid: string,
    here: ReadonlyMap<string, DocumentData>,
    id: string
  ) => DocumentData;
  /** Whether the record can be shown once it is back. */
  readable: (id: string, data: DocumentData, today: string) => boolean;
}

/** A list the person added to. Deleting from one leaves a mark, which the
 *  rules let nothing replace that does not say it means to. */
const personsList = <T extends { id: string }>(
  collection: string,
  { tidy }: AccountList<T>
): BackupKind => ({
  collection,
  drops: ["deletedAt"],
  removed: (data) => data.deletedAt != null,
  unpack: (data, _uid, here, id) => ({
    ...tidy(id, data),
    ...(here.has(id) ? { deletedAt: null } : {}),
  }),
  readable: (id, data) => tidy(id, data) !== null,
});

/** In the order a restore writes them: shoes before the runs in them, and
 *  the exercises a person made before the workouts that name them. */
export const BACKUP_KINDS: readonly BackupKind[] = [
  {
    collection: "shoes",
    // One pair is the default, and one the account has already stays it.
    unpack: ({ role, ...data }, _uid, here) => ({
      ...data,
      ...(isShoeRole(role) || role === null ? { role } : {}),
      ...([...here.values()].some((shoe) => shoe.isDefault === true)
        ? { isDefault: false }
        : {}),
    }),
    readable: (_id, data) => isName(data.name) && isNumber(data.totalKm),
  },
  personsList("customExercises", customExerciseList),
  {
    collection: "workouts",
    drops: ["sharedActivityId"],
    readable: (id, data) =>
      parseSavedWorkout(id, data) !== null &&
      Array.isArray(data.exercises) &&
      data.exercises.every(isObject),
  },
  {
    collection: "runs",
    drops: ["sharedActivityId"],
    removed: (data) => data.isInvalid === true && data.savedAnyway !== true,
    pack: (data) => ({ ...data, points: roundedPoints(data.points) }),
    readable: (id, data) =>
      isNumber(data.distance) &&
      isNumber(data.duration) &&
      parseSavedRun(id, data) !== null,
  },
  {
    collection: "meals",
    drops: ["deletedAt"],
    removed: (data) => !isActiveMealDoc(data),
    unpack: (data) => ({ ...data, deletedAt: null }),
    readable: (_id, data) =>
      isRunDateKey(data.date) && isNumber(data.totalCalories),
  },
  {
    // Each day's target as it stood, which can't be worked out again.
    collection: "dailyNutrition",
    readable: (id, data) => isRunDateKey(id) && isNumber(data.targetCalories),
  },
  {
    collection: "bodyweightLogs",
    drops: ["editId", "editReceipt"],
    readable: (id, data, today) =>
      data.date === id &&
      isRunDateKey(id) &&
      id <= today &&
      isNumber(data.weight) &&
      data.weight >= 20 &&
      data.weight <= 350,
  },
  {
    collection: "waterLog",
    drops: ["waterReceipts"],
    readable: (id, data) => isRunDateKey(id) && isNumber(data.ml),
  },
  {
    collection: "savedRoutines",
    /* Whose session it was decides whether its loads are shown. The person's
       own is written with no author and comes back as theirs, on a new
       account too; anyone else's leaves its loads behind here, as it does on
       the routine's page. */
    pack: ({ sourceAuthorId, ...data }, uid) =>
      isExternalRoutineSource(uid, sourceAuthorId)
        ? {
            ...data,
            sourceAuthorId,
            exercises: redactExternalRoutineExercises(
              uid,
              sourceAuthorId,
              data.exercises ?? []
            ),
          }
        : data,
    unpack: (data, uid) => ({ sourceAuthorId: uid, ...data }),
    readable: (_id, data) =>
      isName(data.name) &&
      Array.isArray(data.exercises) &&
      data.exercises.every(isObject),
  },
  {
    collection: "savedRoutes",
    readable: (_id, data) =>
      isName(data.name) &&
      Array.isArray(data.coords) &&
      data.coords.every(isNumber),
  },
  {
    collection: "foodFavourites",
    readable: (_id, data) => isName(data.name) && isNumber(data.calories),
  },
  {
    collection: "checkins",
    readable: (id, data) => parseCheckin(data)?.weekKey === id,
  },
  personsList("customIntervals", customIntervalList),
  personsList("crossTraining", crossTrainingList),
];

/** A document's values as the file holds them. A date is written so a
 *  person can read it, and marked so it comes back as one. */
export function toBackupValue(value: unknown): unknown {
  if (value instanceof Timestamp)
    return { $date: value.toDate().toISOString() };
  if (Array.isArray(value)) return value.map(toBackupValue);
  if (isObject(value))
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, toBackupValue(child)])
    );
  return value;
}

export function fromBackupValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(fromBackupValue);
  if (!isObject(value)) return value;
  if (typeof value.$date === "string") {
    const ms = Date.parse(value.$date);
    return Number.isNaN(ms) ? null : Timestamp.fromMillis(ms);
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, fromBackupValue(child)])
  );
}

/** A route's points to six decimals, which is 11 cm on the ground: the
 *  figures a phone gives run to fifteen, and are half the file. */
function roundedPoints(points: unknown): unknown {
  const round = (value: unknown) =>
    typeof value === "number" && !Number.isInteger(value)
      ? Math.round(value * 1e6) / 1e6
      : value;
  return Array.isArray(points)
    ? points.map((point: unknown) =>
        isObject(point)
          ? Object.fromEntries(
              Object.entries(point).map(([key, value]) => [key, round(value)])
            )
          : point
      )
    : points;
}
