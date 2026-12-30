/**
 * Tropos full-account JSON backup restore (round-trip partner to
 * `exportAllDataJSON` in `src/lib/export.ts`).
 *
 * Parses and validates `schemaVersion: 1` archives and restores workouts,
 * runs, meals, and bodyweight logs idempotently via deterministic document
 * IDs (`json-<hash>` for workouts/runs/meals, date-keyed `YYYY-MM-DD` for
 * bodyweight) queued through Tropos's durable offline write queue. Optional
 * tape measurements require fresh consent and online, create-only transactions.
 */
import {
  commitMeasurement,
  MeasurementConflict,
  readTapeValues,
  type Measurement,
} from "@/lib/bodyMeasurements";
import { AccountChangedError } from "@/lib/accountCall";
import { Timestamp } from "firebase/firestore";
import {
  commitBulkImportWrites,
  type BulkImportEntry,
  type BulkImportProgress,
} from "@/lib/bulkImportWrite";
import { localDateString } from "@/lib/dateHelpers";
import { matchCatalogExercise } from "@/lib/workoutCsvImport";
import { estimateLiftBurn, estimateRunBurn } from "@/lib/workoutBurn";
import {
  workoutTonnageKg,
  type WorkoutExercise,
  type WorkoutSet,
} from "@/lib/savedWorkouts";
import { runDocument, type FinishedRun } from "@/lib/runCompletion";
import { isTimedExerciseId } from "@/features/program/repUnits";
import {
  CIRCUIT_FORMAT,
  workoutCircuit,
} from "@/features/circuit/savedCircuit";
import { circuitBurn } from "@/features/circuit/circuitRules";

export const MAX_ARCHIVE_JSON_BYTES = 25 * 1024 * 1024;
const MAX_ITEMS_PER_DOMAIN = 2000;
const MIN_WEIGHT_KG = 20;
const MAX_WEIGHT_KG = 350;
const DAY_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type JsonArchiveImportErrorCode =
  | "ARCHIVE_TOO_LARGE"
  | "ARCHIVE_INVALID_JSON"
  | "ARCHIVE_UNSUPPORTED_SCHEMA"
  | "ARCHIVE_EMPTY"
  | "MEASUREMENTS_FAILED";

export class JsonArchiveImportError extends Error {
  readonly code: JsonArchiveImportErrorCode;
  constructor(code: JsonArchiveImportErrorCode, message: string) {
    super(message);
    this.name = "JsonArchiveImportError";
    this.code = code;
  }
}

export interface ParseJsonArchiveOptions {
  /** Body weight in kg for calorie burn estimation; defaults to 75 kg. */
  weightKg?: number;
  /** Local "YYYY-MM-DD" upper bound for bodyweight entries. */
  todayKey?: string;
  /** Explicit, per-restore agreement. Never read it from the file. */
  includeMeasurements?: boolean;
  /** Optional progress callback as write batches commit. */
  onProgress?: (progress: BulkImportProgress) => void;
}

export interface RestoredWorkoutRecord {
  docId: string;
  date: string;
  data: Record<string, unknown>;
}

export interface RestoredRunRecord {
  docId: string;
  date: string;
  data: Record<string, unknown>;
}

export interface RestoredMealRecord {
  docId: string;
  date: string;
  data: Record<string, unknown>;
}

export interface RestoredBodyweightRecord {
  docId: string;
  date: string;
  weightKg: number;
  timestampMs: number;
}

export interface ParsedJsonArchive {
  workouts: RestoredWorkoutRecord[];
  runs: RestoredRunRecord[];
  meals: RestoredMealRecord[];
  bodyweight: RestoredBodyweightRecord[];
  measurements: Pick<Measurement, "date" | "cm">[];
  skippedMeasurements: number;
  totalItems: number;
}

export interface ImportedJsonArchiveSummary {
  workouts: number;
  runs: number;
  meals: number;
  bodyweight: number;
  measurements: number;
  existingMeasurements: number;
  totalItems: number;
}

function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function parseValidDayKey(
  value: unknown
): { date: string; noonMs: number } | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const m = DAY_KEY_RE.exec(trimmed);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(y, mo - 1, d, 12, 0, 0);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== mo - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return { date: localDateString(dt), noonMs: dt.getTime() };
}

function finiteNonNegative(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

function normalizeSetType(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "warmup" || s === "dropset" || s === "failure") return s;
  return "working";
}

function parseWorkouts(
  rawList: unknown,
  bodyweightKg: number,
  explicitWeight: boolean
): RestoredWorkoutRecord[] {
  if (!Array.isArray(rawList)) return [];
  const out: RestoredWorkoutRecord[] = [];

  for (const item of rawList) {
    if (out.length >= MAX_ITEMS_PER_DOMAIN) break;
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const day = parseValidDayKey(rec.date);
    if (!day) continue;
    const circuit = restoreCircuit(rec, day, bodyweightKg, explicitWeight);
    if (circuit) {
      out.push(circuit);
      continue;
    }
    if (!Array.isArray(rec.exercises) || rec.exercises.length === 0) continue;

    const preliminary: WorkoutExercise[] = [];
    let totalSets = 0;

    for (const rawEx of rec.exercises) {
      if (!rawEx || typeof rawEx !== "object") continue;
      const exRec = rawEx as Record<string, unknown>;
      const rawName = typeof exRec.name === "string" ? exRec.name.trim() : "";
      if (!rawName || !Array.isArray(exRec.sets)) continue;

      const matched = matchCatalogExercise(rawName);
      const sets: WorkoutSet[] = [];
      for (const rawSet of exRec.sets) {
        if (!rawSet || typeof rawSet !== "object") continue;
        const sRec = rawSet as Record<string, unknown>;
        const reps = Math.round(finiteNonNegative(sRec.reps));
        if (reps <= 0) continue;
        const weightKg =
          Math.round(finiteNonNegative(sRec.weightKg) * 100) / 100;
        const rawRpe =
          typeof sRec.rpe === "number" &&
          Number.isFinite(sRec.rpe) &&
          sRec.rpe >= 1 &&
          sRec.rpe <= 10
            ? Math.round(sRec.rpe * 2) / 2
            : undefined;
        sets.push({
          setNumber: sets.length + 1,
          reps,
          weightKg,
          type: normalizeSetType(sRec.type),
          ...(rawRpe !== undefined ? { rpe: rawRpe } : {}),
        });
      }

      if (sets.length === 0) continue;
      totalSets += sets.length;
      // A hold's unit, or for a backup from before it was written, the
      // catalogue's: its `reps` are seconds either way.
      const repUnit =
        exRec.repUnit === "seconds" || exRec.repUnit === "reps"
          ? exRec.repUnit
          : isTimedExerciseId(matched.exerciseId)
            ? ("seconds" as const)
            : undefined;
      preliminary.push({
        exerciseId: matched.exerciseId,
        exerciseName: matched.exerciseName,
        category: matched.category,
        ...(repUnit ? { repUnit } : {}),
        sets,
        caloriesBurned: 0,
      });
    }

    if (preliminary.length === 0) continue;

    const durationMinutes = Math.max(10, Math.round(totalSets * 2.5));
    const totalVolume = workoutTonnageKg({ exercises: preliminary });
    const totalCalories = estimateLiftBurn({
      durationMinutes,
      tonnageKg: totalVolume,
      bodyweightKg,
      completedSetCount: totalSets,
    });
    const exercises: WorkoutExercise[] = preliminary.map((ex) => ({
      ...ex,
      caloriesBurned: Math.round(
        (totalCalories * ex.sets.length) / Math.max(1, totalSets)
      ),
    }));

    const fingerprint = [
      "workout",
      day.date,
      exercises
        .map(
          (e) =>
            `${e.exerciseId}:${e.sets.map((s) => `${s.weightKg}x${s.reps}`).join(",")}`
        )
        .join(";"),
    ].join("|");

    out.push({
      docId: `json-${fnv1a32(fingerprint)}`,
      date: day.date,
      data: {
        date: day.date,
        exercises,
        totalCalories,
        totalVolume,
        durationMinutes,
        notes: "Restored from Tropos backup",
        burnContext: { bodyweightKg, inferred: !explicitWeight },
        createdAt: Timestamp.fromMillis(day.noonMs),
      },
    });
  }

  return out;
}

/**
 * A backed-up circuit, saved again as `completeCircuit` saves one (Circ1):
 * `format: "circuit"`, the circuit whole under `circuit` and no exercises,
 * so it moves no plan and makes no lifting best. Only a circuit
 * `workoutCircuit` can read is restored; a backup from before the export
 * kept it whole has too little to save, and is skipped.
 */
function restoreCircuit(
  rec: Record<string, unknown>,
  day: { date: string; noonMs: number },
  bodyweightKg: number,
  explicitWeight: boolean
): RestoredWorkoutRecord | null {
  const circuit = workoutCircuit({
    format: CIRCUIT_FORMAT,
    circuit: rec.circuit,
  });
  if (!circuit) return null;
  const fingerprint = [
    "circuit",
    day.date,
    circuit.circuitId,
    circuit.level,
    circuit.intervalsDone,
    circuit.activeSeconds,
  ].join("|");
  return {
    docId: `json-${fnv1a32(fingerprint)}`,
    date: day.date,
    data: {
      date: day.date,
      exercises: [],
      totalCalories: circuitBurn({
        activeSeconds: circuit.activeSeconds,
        bodyweightKg,
        effort: circuit.effort,
      }),
      burnContext: { bodyweightKg, inferred: !explicitWeight },
      durationMinutes: Math.max(1, Math.round(circuit.activeSeconds / 60)),
      totalVolume: 0,
      notes: circuit.name,
      source: "free",
      format: CIRCUIT_FORMAT,
      circuit,
      createdAt: Timestamp.fromMillis(day.noonMs),
    },
  };
}

function parseRuns(
  rawList: unknown,
  bodyweightKg: number
): RestoredRunRecord[] {
  if (!Array.isArray(rawList)) return [];
  const out: RestoredRunRecord[] = [];

  for (const item of rawList) {
    if (out.length >= MAX_ITEMS_PER_DOMAIN) break;
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const day = parseValidDayKey(rec.date);
    if (!day) continue;

    const distanceKm = finiteNonNegative(rec.distanceKm);
    const distance = Math.round(distanceKm * 1000);
    const durationSec = Math.round(finiteNonNegative(rec.durationSec));
    if (distance <= 0 || durationSec <= 0) continue;

    const rawPace = finiteNonNegative(rec.avgPaceSecPerKm);
    const avgPaceSeconds =
      rawPace > 0 ? Math.round(rawPace) : Math.round(durationSec / distanceKm);
    const elevationGain = Math.round(finiteNonNegative(rec.elevationGainM));
    const activityType =
      typeof rec.activityType === "string" && rec.activityType.trim()
        ? rec.activityType.trim()
        : "freerun";
    const place =
      rec.place === "treadmill" ? ("treadmill" as const) : undefined;
    const calories = estimateRunBurn({ distanceKm, bodyweightKg });

    const finishedRun: FinishedRun = {
      points: [],
      startedAt: day.noonMs,
      recordingStartedAt: day.noonMs,
      finishedAt: day.noonMs + durationSec * 1000,
      distance,
      elapsed: durationSec,
      avgPaceSeconds,
      calories,
      elevationGain,
      splits: [],
      runConfig: null,
      notes: "Restored from Tropos backup",
      relativeEffort: null,
      paceVerdictTone: null,
      isInvalid: false,
      invalidReason: null,
      routeQuality: null,
      shoeId: null,
      bestEfforts: [],
    };

    const docData = {
      ...runDocument(finishedRun, new Date(day.noonMs + durationSec * 1000)),
      activityType,
      place: place ?? null,
    };
    const fingerprint = [
      "run",
      day.date,
      distance,
      durationSec,
      elevationGain,
      activityType,
      place ?? "",
    ].join("|");

    out.push({
      docId: `json-${fnv1a32(fingerprint)}`,
      date: day.date,
      data: docData,
    });
  }

  return out;
}

function parseMeals(rawList: unknown): RestoredMealRecord[] {
  if (!Array.isArray(rawList)) return [];
  const out: RestoredMealRecord[] = [];
  const seenCounts = new Map<string, number>();

  for (const item of rawList) {
    if (out.length >= MAX_ITEMS_PER_DOMAIN) break;
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const day = parseValidDayKey(rec.date);
    if (!day) continue;

    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const calories = Math.round(finiteNonNegative(rec.calories));
    const protein = Math.round(finiteNonNegative(rec.proteinG) * 10) / 10;
    const carbs = Math.round(finiteNonNegative(rec.carbsG) * 10) / 10;
    const fat = Math.round(finiteNonNegative(rec.fatG) * 10) / 10;
    if (!name && calories <= 0) continue;

    const label = name || "Restored meal";
    const baseKey = `meal|${day.date}|${label}|${calories}|${protein}|${carbs}|${fat}`;
    const occ = seenCounts.get(baseKey) ?? 0;
    seenCounts.set(baseKey, occ + 1);

    out.push({
      docId: `json-${fnv1a32(`${baseKey}|${occ}`)}`,
      date: day.date,
      data: {
        date: day.date,
        foodName: label,
        items: [
          {
            name: label,
            portionSize: "1 serving",
            calories,
            protein,
            carbs,
            fat,
          },
        ],
        totalCalories: calories,
        totalProtein: protein,
        totalCarbs: carbs,
        totalFat: fat,
        source: "import",
        createdAt: Timestamp.fromMillis(day.noonMs + occ * 1000),
      },
    });
  }

  return out;
}

function parseBodyweight(
  rawList: unknown,
  todayKey: string
): RestoredBodyweightRecord[] {
  if (!Array.isArray(rawList)) return [];
  const byDate = new Map<string, RestoredBodyweightRecord>();

  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const day = parseValidDayKey(rec.date);
    if (!day || day.date > todayKey) continue;

    const weightKg = finiteNonNegative(rec.weightKg);
    if (weightKg < MIN_WEIGHT_KG || weightKg > MAX_WEIGHT_KG) continue;

    byDate.set(day.date, {
      docId: day.date,
      date: day.date,
      weightKg: Math.round(weightKg * 100) / 100,
      timestampMs: day.noonMs,
    });
  }

  const entries = [...byDate.values()].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  return entries.length > MAX_ITEMS_PER_DOMAIN
    ? entries.slice(-MAX_ITEMS_PER_DOMAIN)
    : entries;
}

function parseMeasurements(raw: unknown, todayKey: string) {
  const byDate = new Map<string, ParsedJsonArchive["measurements"][number]>();
  if (!Array.isArray(raw)) return [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const day = parseValidDayKey(row.date);
    if (!day || day.date > todayKey) continue;
    const cm = readTapeValues(row.cm);
    if (cm) byDate.set(day.date, { date: day.date, cm });
  }
  return [...byDate.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_ITEMS_PER_DOMAIN);
}

/**
 * Pure parser: validates and converts a Tropos `FullDataExport` JSON string
 * into a preview. Nothing is written until the person confirms.
 */
export function parseFullBackupJson(
  jsonText: string,
  options: ParseJsonArchiveOptions = {}
): ParsedJsonArchive {
  if (jsonText.length > MAX_ARCHIVE_JSON_BYTES) {
    throw new JsonArchiveImportError(
      "ARCHIVE_TOO_LARGE",
      "This backup file is too large to import."
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText.replace(/^\uFEFF/, ""));
  } catch {
    throw new JsonArchiveImportError(
      "ARCHIVE_INVALID_JSON",
      "This file isn’t a valid JSON backup."
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new JsonArchiveImportError(
      "ARCHIVE_UNSUPPORTED_SCHEMA",
      "This file isn’t a Tropos backup archive."
    );
  }

  const root = parsed as Record<string, unknown>;
  if (root.schemaVersion !== 1) {
    throw new JsonArchiveImportError(
      "ARCHIVE_UNSUPPORTED_SCHEMA",
      "This backup version isn’t supported. Export a fresh Tropos JSON backup and try again."
    );
  }

  const explicitWeight = !!(options.weightKg && options.weightKg > 0);
  const bodyweightKg = explicitWeight ? options.weightKg! : 75;
  const todayKey = options.todayKey ?? localDateString();

  const workouts = parseWorkouts(root.workouts, bodyweightKg, explicitWeight);
  const runs = parseRuns(root.runs, bodyweightKg);
  const meals = parseMeals(root.meals);
  const bodyweight = parseBodyweight(root.bodyweight, todayKey);
  const measurements = parseMeasurements(root.measurements, todayKey);
  const skippedMeasurements = Array.isArray(root.measurements)
    ? root.measurements.length - measurements.length
    : 0;
  const totalItems =
    workouts.length +
    runs.length +
    meals.length +
    bodyweight.length +
    measurements.length;

  if (totalItems === 0) {
    throw new JsonArchiveImportError(
      "ARCHIVE_EMPTY",
      "No restorable records were found in this backup."
    );
  }

  return {
    workouts,
    runs,
    meals,
    bodyweight,
    measurements,
    skippedMeasurements,
    totalItems,
  };
}

/**
 * Restores a Tropos `FullDataExport` JSON backup into the user's workouts,
 * runs, meals, and bodyweight collections using deterministic idempotent IDs.
 */
export async function importFullBackupJson(
  uid: string,
  jsonText: string,
  options: ParseJsonArchiveOptions = {}
): Promise<ImportedJsonArchiveSummary> {
  return restoreParsedBackup(
    uid,
    parseFullBackupJson(jsonText, options),
    options
  );
}

/** Restore the exact records shown for confirmation without parsing twice. */
export async function restoreParsedBackup(
  uid: string,
  archive: ParsedJsonArchive,
  options: ParseJsonArchiveOptions = {}
): Promise<ImportedJsonArchiveSummary> {
  const writes: BulkImportEntry[] = [];
  for (const w of archive.workouts) {
    writes.push({
      collectionPath: `users/${uid}/workouts`,
      docId: w.docId,
      data: w.data,
    });
  }
  for (const r of archive.runs) {
    writes.push({
      collectionPath: `users/${uid}/runs`,
      docId: r.docId,
      data: r.data,
    });
  }
  for (const m of archive.meals) {
    writes.push({
      collectionPath: `users/${uid}/meals`,
      docId: m.docId,
      data: m.data,
    });
  }
  for (const bw of archive.bodyweight) {
    const ts = Timestamp.fromMillis(bw.timestampMs);
    writes.push({
      collectionPath: `users/${uid}/bodyweightLogs`,
      docId: bw.docId,
      merge: true,
      data: {
        date: bw.date,
        weight: bw.weightKg,
        source: "import",
        createdAt: ts,
        updatedAt: ts,
      },
    });
  }

  // Keep measurements out of the general offline queue. Passing null for
  // the previous entry makes the transaction refuse even a concurrent edit.
  const selected = options.includeMeasurements ? archive.measurements : [];
  let measurements = 0;
  let existingMeasurements = 0;
  const total = writes.length + selected.length;
  for (const { date, cm } of selected) {
    try {
      await commitMeasurement(uid, date, null, { cm, agreed: true });
      measurements++;
    } catch (err) {
      if (err instanceof MeasurementConflict) {
        existingMeasurements++;
      } else if (err instanceof AccountChangedError) {
        throw err;
      } else {
        throw new JsonArchiveImportError(
          "MEASUREMENTS_FAILED",
          "Couldn’t finish restoring measurements. Check your connection and health agreement, then try again. Existing measurements are safe."
        );
      }
    }
    options.onProgress?.({
      written: measurements + existingMeasurements,
      total,
    });
  }
  if (writes.length) {
    await commitBulkImportWrites(uid, writes, ({ written }) =>
      options.onProgress?.({ written: selected.length + written, total })
    );
  }

  return {
    workouts: archive.workouts.length,
    runs: archive.runs.length,
    meals: archive.meals.length,
    bodyweight: archive.bodyweight.length,
    measurements,
    existingMeasurements,
    totalItems: writes.length + measurements,
  };
}
