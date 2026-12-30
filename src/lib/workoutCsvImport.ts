/**
 * Lifting workout CSV import (Hevy, Strong, and Tropos CSV exports —
 * competitive roadmap P1 #7).
 *
 * Parses RFC 4180 CSV (including UTF-8 BOM and European `;`-delimited Strong
 * exports) without external dependencies, matches exercise names to Tropos's
 * catalogue with a safe custom fallback, converts lb → kg when needed, derives
 * tonnage and calorie burn via the canonical formulas, and queues idempotent
 * durable writes into `users/{uid}/workouts/csv-<hash>`, leaving out the
 * workouts that are in the account already.
 */
import { Timestamp, type DocumentData } from "firebase/firestore";
import {
  commitBulkImportWrites,
  type BulkImportEntry,
  type BulkImportProgress,
} from "@/lib/bulkImportWrite";
import { localDateString } from "@/lib/dateHelpers";
import {
  importDateReader,
  type DateOrderSource,
  type ImportDateOptions,
} from "@/lib/importDates";
import { accountDocs, heldOnce } from "@/lib/importExisting";
import {
  ImportError,
  nothingFound,
  type ImportCounts,
} from "@/lib/importResult";
import { EXERCISES, type Exercise } from "@/lib/exercises";
import { lbToKg } from "@/lib/weightUnits";
import { estimateLiftBurn } from "@/lib/workoutBurn";
import {
  parseSavedWorkout,
  workoutTonnageKg,
  type WorkoutExercise,
  type WorkoutSet,
} from "@/lib/savedWorkouts";

export const MAX_WORKOUT_CSV_BYTES = 10 * 1024 * 1024;
export const MAX_IMPORTED_WORKOUTS = 500;

export type WorkoutCsvSource = "hevy" | "strong" | "tropos";

export type WorkoutCsvImportErrorCode =
  "CSV_TOO_LARGE" | "CSV_EMPTY" | "CSV_UNRECOGNIZED_FORMAT" | "CSV_NO_WORKOUTS";

export class WorkoutCsvImportError extends ImportError {
  readonly code: WorkoutCsvImportErrorCode;
  constructor(code: WorkoutCsvImportErrorCode, message: string) {
    super(message);
    this.name = "WorkoutCsvImportError";
    this.code = code;
  }
}

export interface ParseWorkoutCsvOptions extends ImportDateOptions {
  /** Body weight in kg for calorie burn estimation; defaults to 75 kg. */
  weightKg?: number;
  /** Default unit when a CSV header omits kg/lbs (e.g. Strong bare `Weight`). */
  defaultWeightUnit?: "kg" | "lbs";
  /** Optional progress callback as write batches commit. */
  onProgress?: (progress: BulkImportProgress) => void;
}

export interface ParsedCsvWorkout {
  /** Deterministic id (`csv-...`) so re-importing the same file is idempotent. */
  importId: string;
  date: string;
  startedAtMs: number;
  title: string;
  notes: string;
  durationMinutes: number;
  exercises: WorkoutExercise[];
  /** Where each session of an exercise starts among its sets, by exercise
   *  id. More than one only in a Tropos file, whose days hold every session
   *  of the day. */
  sessionStarts?: Readonly<Record<string, readonly number[]>>;
  totalVolume: number;
  totalCalories: number;
  setCount: number;
}

export interface ParsedWorkoutCsvResult {
  source: WorkoutCsvSource;
  /** In the file's order. */
  workouts: ParsedCsvWorkout[];
  totalSets: number;
  /** Sets left out because they are dated after today. */
  futureRows: number;
  /** Sets left out because their date could not be read. */
  unreadRows: number;
  dateOrderFrom: DateOrderSource;
}

export interface ImportedWorkoutsSummary extends ImportCounts {
  source: WorkoutCsvSource;
  totalSets: number;
  earliestDate: string;
  latestDate: string;
}

function stripFormulaPrefix(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    trimmed[0] === "'" &&
    /^[=+\-@]/.test(trimmed[1])
  ) {
    return trimmed.slice(1);
  }
  return trimmed;
}

function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function detectDelimiter(headerLine: string): "," | ";" {
  let inQuotes = false;
  let commas = 0;
  let semis = 0;
  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === ",") commas++;
      else if (ch === ";") semis++;
    }
  }
  return semis > commas ? ";" : ",";
}

/** RFC 4180 CSV parser supporting quoted fields, embedded newlines, and `,` or `;`. */
function parseCsvRows(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, "");
  const firstNewline = text.search(/\r?\n/);
  const firstLine = firstNewline === -1 ? text : text.slice(0, firstNewline);
  const delimiter = detectDelimiter(firstLine);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }

  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  return rows;
}

function parseFiniteNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/,/g, ".");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseDurationMinutes(raw: string | undefined): number | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (!s) return null;

  let totalSec = 0;
  let matched = false;
  const hMatch = /(\d+(?:\.\d+)?)\s*h/.exec(s);
  const mMatch = /(\d+(?:\.\d+)?)\s*m(?:in)?/.exec(s);
  const sMatch = /(\d+(?:\.\d+)?)\s*s/.exec(s);
  if (hMatch) {
    totalSec += Number(hMatch[1]) * 3600;
    matched = true;
  }
  if (mMatch) {
    totalSec += Number(mMatch[1]) * 60;
    matched = true;
  }
  if (sMatch) {
    totalSec += Number(sMatch[1]);
    matched = true;
  }
  if (matched && totalSec > 0) {
    return Math.max(1, Math.round(totalSec / 60));
  }

  const plain = parseFiniteNumber(s);
  if (plain !== null && plain > 0) {
    // Strong sometimes exports duration in seconds (e.g. 2700)
    return plain > 300
      ? Math.max(1, Math.round(plain / 60))
      : Math.round(plain);
  }
  return null;
}

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function slugifyCustom(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug ? `custom-${slug}` : `custom-${fnv1a32(name)}`;
}

// Common Hevy / Strong exercise titles mapped to Tropos catalogue ids.
const COMMON_ALIASES: Record<string, string> = {
  "bench press barbell": "bench-press",
  "barbell bench press": "bench-press",
  "bench press dumbbell": "db-bench",
  "incline bench press dumbbell": "incline-db-press",
  "decline bench press dumbbell": "decline-db-press",
  "squat barbell": "squat",
  "back squat": "squat",
  "barbell back squat": "squat",
  "squat smith machine": "smith-machine-squat",
  "deadlift barbell": "deadlift",
  "conventional deadlift": "deadlift",
  "romanian deadlift barbell": "romanian-deadlift",
  "romanian deadlift dumbbell": "db-rdl",
  "bent over row barbell": "barbell-row",
  "bent over row": "barbell-row",
  "bent over one arm row dumbbell": "db-row",
  "dumbbell row": "db-row",
  "overhead press barbell": "overhead-press",
  "military press": "overhead-press",
  "shoulder press dumbbell": "db-shoulder-press",
  "overhead press dumbbell": "db-shoulder-press",
  "bicep curl barbell": "barbell-curl",
  "bicep curl dumbbell": "db-curl",
  "bicep curl cable": "cable-curl",
  "triceps rope pushdown": "rope-tricep-pushdown",
  "tricep pushdown cable": "rope-tricep-pushdown",
  "triceps pushdown": "rope-tricep-pushdown",
  "tricep pushdown": "rope-tricep-pushdown",
  "lat pulldown cable": "lat-pulldown",
  "seated cable row v grip": "seated-row",
  "seated row cable": "seated-row",
  "pull up": "pull-ups",
  "chin up": "chin-ups",
  "push up": "push-ups",
  "face pull": "face-pulls",
  "face pull cable": "face-pulls",
  "skullcrusher barbell": "skull-crushers",
  "skull crusher": "skull-crushers",
  "bulgarian split squat": "bulgarian-split",
  "bulgarian split squat dumbbell": "bulgarian-split",
  "leg press machine": "leg-press",
  "leg extension machine": "leg-extension",
  "seated leg curl machine": "seated-leg-curl",
  "hip thrust barbell": "hip-thrust",
  "lateral raise dumbbell": "lateral-raise",
  "lateral raise cable": "cable-lateral-raise",
  "hammer curl dumbbell": "hammer-curl",
  "hanging leg raise": "leg-raise",
};

interface ExerciseLookup {
  byId: Map<string, Exercise>;
  byNormalizedName: Map<string, Exercise>;
}

let cachedLookup: ExerciseLookup | null = null;

function getExerciseLookup(): ExerciseLookup {
  if (cachedLookup) return cachedLookup;
  const byId = new Map<string, Exercise>();
  const byNormalizedName = new Map<string, Exercise>();
  for (const ex of EXERCISES) {
    byId.set(ex.id, ex);
    byNormalizedName.set(normalizeName(ex.name), ex);
  }
  cachedLookup = { byId, byNormalizedName };
  return cachedLookup;
}

export function matchCatalogExercise(rawName: string): {
  exerciseId: string;
  exerciseName: string;
  category: string;
} {
  const trimmed = stripFormulaPrefix(rawName);
  const { byId, byNormalizedName } = getExerciseLookup();
  const fullNorm = normalizeName(trimmed);

  // 1. Direct catalogue match (exact name or id)
  const exact =
    byNormalizedName.get(fullNorm) ?? byId.get(trimmed.toLowerCase());
  if (exact) {
    return {
      exerciseId: exact.id,
      exerciseName: exact.name,
      category: exact.category,
    };
  }

  // 2. Curated Hevy/Strong alias match on full normalized name
  const directAliasId = COMMON_ALIASES[fullNorm];
  if (directAliasId) {
    const aliasEx = byId.get(directAliasId);
    if (aliasEx) {
      return {
        exerciseId: aliasEx.id,
        exerciseName: aliasEx.name,
        category: aliasEx.category,
      };
    }
  }

  // 3. Parse parenthetical equipment suffix e.g. "Bench Press (Dumbbell)"
  const parenMatch = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(trimmed);
  if (parenMatch) {
    const baseNorm = normalizeName(parenMatch[1]);
    const equipNorm = normalizeName(parenMatch[2]);
    const candidates = [
      `${equipNorm} ${baseNorm}`,
      `${baseNorm} ${equipNorm}`,
      baseNorm,
    ];
    for (const cand of candidates) {
      const hit =
        byNormalizedName.get(cand) ??
        (COMMON_ALIASES[cand] ? byId.get(COMMON_ALIASES[cand]) : undefined);
      if (hit) {
        return {
          exerciseId: hit.id,
          exerciseName: hit.name,
          category: hit.category,
        };
      }
    }
  }

  // 4. Plural/singular fallback ("Pull Up" -> "Pull-Ups")
  const pluralHit =
    byNormalizedName.get(`${fullNorm}s`) ??
    (fullNorm.endsWith("s")
      ? byNormalizedName.get(fullNorm.slice(0, -1))
      : undefined);
  if (pluralHit) {
    return {
      exerciseId: pluralHit.id,
      exerciseName: pluralHit.name,
      category: pluralHit.category,
    };
  }

  return {
    exerciseId: slugifyCustom(trimmed),
    exerciseName: trimmed,
    category: "Full Body",
  };
}

function normalizeSetType(rawType: string | undefined): string {
  const s = stripFormulaPrefix(rawType ?? "").toLowerCase();
  if (s === "w" || s === "warmup" || s === "warm up" || s === "warm-up") {
    return "warmup";
  }
  if (s === "d" || s === "dropset" || s === "drop set" || s === "drop-set") {
    return "dropset";
  }
  if (s === "f" || s === "failure") {
    return "failure";
  }
  return "working";
}

function roundWeightKg(kg: number): number {
  return Math.round(Math.max(0, kg) * 100) / 100;
}

interface RawSetRow {
  workoutKey: string;
  date: string;
  startedAtMs: number;
  endedAtMs: number | null;
  title: string;
  workoutNotes: string;
  durationMinutes: number | null;
  exerciseName: string;
  exerciseNotes: string;
  /** The set's number in its session, which a Tropos file gives. */
  setNumber: number | null;
  weightKg: number;
  reps: number;
  durationSeconds: number;
  setType: string;
  rpe: number | undefined;
}

interface ColumnMap {
  source: WorkoutCsvSource;
  weightUnit: "kg" | "lbs";
  idx: Record<string, number>;
}

function detectColumns(
  headerRow: string[],
  defaultWeightUnit: "kg" | "lbs"
): ColumnMap | null {
  const norm = headerRow.map((h) => h.trim().toLowerCase());
  const indexOf = (...names: string[]): number => {
    for (const n of names) {
      const i = norm.indexOf(n);
      if (i !== -1) return i;
    }
    return -1;
  };

  // Hevy format: title, start_time, end_time, exercise_title, set_type, weight_kg|weight_lbs, reps
  const hevyExercise = indexOf("exercise_title");
  const hevyStart = indexOf("start_time");
  if (hevyExercise !== -1 && hevyStart !== -1) {
    const weightKgIdx = indexOf("weight_kg");
    const weightLbsIdx = indexOf("weight_lbs", "weight_lb");
    return {
      source: "hevy",
      weightUnit: weightLbsIdx !== -1 && weightKgIdx === -1 ? "lbs" : "kg",
      idx: {
        title: indexOf("title"),
        start: hevyStart,
        end: indexOf("end_time"),
        workoutNotes: indexOf("description"),
        exercise: hevyExercise,
        exerciseNotes: indexOf("exercise_notes"),
        setType: indexOf("set_type"),
        weight: weightKgIdx !== -1 ? weightKgIdx : weightLbsIdx,
        reps: indexOf("reps"),
        durationSeconds: indexOf("duration_seconds"),
        rpe: indexOf("rpe"),
      },
    };
  }

  // Strong format: Date, Workout Name, Duration, Exercise Name, Set Order, Weight[ (kg|lbs)], Reps
  const strongExercise = indexOf("exercise name");
  const strongDate = indexOf("date");
  if (strongExercise !== -1 && strongDate !== -1) {
    const weightKgIdx = indexOf("weight (kg)");
    const weightLbsIdx = indexOf("weight (lbs)", "weight (lb)");
    const bareWeightIdx = indexOf("weight");
    const weightIdx =
      weightKgIdx !== -1
        ? weightKgIdx
        : weightLbsIdx !== -1
          ? weightLbsIdx
          : bareWeightIdx;
    const weightUnit: "kg" | "lbs" =
      weightLbsIdx !== -1
        ? "lbs"
        : weightKgIdx !== -1
          ? "kg"
          : defaultWeightUnit;
    return {
      source: "strong",
      weightUnit,
      idx: {
        title: indexOf("workout name"),
        start: strongDate,
        duration: indexOf("duration"),
        workoutNotes: indexOf("workout notes"),
        exercise: strongExercise,
        exerciseNotes: indexOf("notes"),
        setOrder: indexOf("set order"),
        weight: weightIdx,
        reps: indexOf("reps"),
        durationSeconds: indexOf("seconds"),
        rpe: indexOf("rpe"),
      },
    };
  }

  // Tropos export format: Date, Exercise, Set, Weight (kg), Reps, Type[, RPE]
  const troposExercise = indexOf("exercise");
  const troposDate = indexOf("date");
  const troposReps = indexOf("reps");
  if (troposExercise !== -1 && troposDate !== -1 && troposReps !== -1) {
    const weightKgIdx = indexOf("weight (kg)", "weight");
    const weightLbsIdx = indexOf("weight (lbs)", "weight (lb)");
    return {
      source: "tropos",
      weightUnit: weightLbsIdx !== -1 && weightKgIdx === -1 ? "lbs" : "kg",
      idx: {
        start: troposDate,
        exercise: troposExercise,
        setNumber: indexOf("set"),
        weight: weightKgIdx !== -1 ? weightKgIdx : weightLbsIdx,
        reps: troposReps,
        setType: indexOf("type"),
        rpe: indexOf("rpe"),
      },
    };
  }

  return null;
}

function cell(row: string[], index: number | undefined): string {
  if (index === undefined || index < 0 || index >= row.length) return "";
  return row[index] ?? "";
}

/** A workout with what its exercises and sets add up to, and an id made of
 *  them, so the same workout always lands on the same document. */
function csvWorkout(
  source: WorkoutCsvSource,
  bodyweightKg: number,
  parts: Pick<ParsedCsvWorkout, "date" | "startedAtMs" | "title" | "notes"> & {
    /** The minutes the file gives, else they are worked out from the sets. */
    minutes: number | null;
    exercises: readonly WorkoutExercise[];
  }
): ParsedCsvWorkout {
  const setCount = parts.exercises.reduce((n, ex) => n + ex.sets.length, 0);
  const durationMinutes =
    parts.minutes !== null && parts.minutes > 0
      ? parts.minutes
      : Math.max(10, Math.round(setCount * 2.5));
  const totalVolume = workoutTonnageKg({ exercises: [...parts.exercises] });
  const totalCalories = estimateLiftBurn({
    durationMinutes,
    tonnageKg: totalVolume,
    bodyweightKg,
    completedSetCount: setCount,
  });
  const fingerprint = [
    source,
    parts.date,
    parts.title,
    parts.exercises
      .map(
        (e) =>
          `${e.exerciseId}:${e.sets.map((s) => `${s.weightKg}x${s.reps}`).join(",")}`
      )
      .join(";"),
  ].join("|");
  return {
    importId: `csv-${fnv1a32(fingerprint)}`,
    date: parts.date,
    startedAtMs: parts.startedAtMs,
    title: parts.title,
    notes: parts.notes,
    durationMinutes,
    exercises: parts.exercises.map((ex) => ({
      ...ex,
      caloriesBurned: Math.round(
        (totalCalories * ex.sets.length) / Math.max(1, setCount)
      ),
    })),
    totalVolume,
    totalCalories,
    setCount,
  };
}

/**
 * Pure parser: converts Hevy, Strong, or Tropos workout CSV text into
 * canonical Tropos workout records ready for persistence.
 */
export function parseWorkoutsCsv(
  csvText: string,
  options: ParseWorkoutCsvOptions = {}
): ParsedWorkoutCsvResult {
  if (csvText.length > MAX_WORKOUT_CSV_BYTES) {
    throw new WorkoutCsvImportError(
      "CSV_TOO_LARGE",
      "This file is too large to import."
    );
  }

  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new WorkoutCsvImportError(
      "CSV_EMPTY",
      "This CSV file doesn’t contain any workout sets."
    );
  }

  const defaultWeightUnit = options.defaultWeightUnit ?? "kg";
  const cols = detectColumns(rows[0], defaultWeightUnit);
  if (!cols) {
    throw new WorkoutCsvImportError(
      "CSV_UNRECOGNIZED_FORMAT",
      "Couldn’t recognise this CSV format. Export workouts from Hevy, Strong or Tropos and try again."
    );
  }

  const today = options.todayKey ?? localDateString();
  const rawSets: RawSetRow[] = [];
  let futureRows = 0;
  let unreadRows = 0;
  const dates = importDateReader(
    rows.slice(1).map((row) => cell(row, cols.idx.start)),
    options
  );

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const startRaw = cell(row, cols.idx.start);
    if (!startRaw.trim()) continue;

    const rawExercise = stripFormulaPrefix(cell(row, cols.idx.exercise));
    if (!rawExercise) continue;

    // Skip Strong non-set rows ("Rest Timer", "Note") and Tropos circuit rows.
    const setOrderRaw = cell(row, cols.idx.setOrder).trim().toLowerCase();
    if (setOrderRaw === "rest timer" || setOrderRaw === "note") continue;

    const rawType = cell(row, cols.idx.setType);
    if (stripFormulaPrefix(rawType).toLowerCase() === "circuit") continue;

    const setType =
      cols.source === "strong"
        ? normalizeSetType(setOrderRaw)
        : normalizeSetType(rawType);

    const rawWeight = parseFiniteNumber(cell(row, cols.idx.weight)) ?? 0;
    const weightKg = roundWeightKg(
      cols.weightUnit === "lbs" ? lbToKg(rawWeight) : rawWeight
    );
    const reps = Math.max(
      0,
      Math.round(parseFiniteNumber(cell(row, cols.idx.reps)) ?? 0)
    );
    const durationSeconds = Math.max(
      0,
      Math.round(parseFiniteNumber(cell(row, cols.idx.durationSeconds)) ?? 0)
    );
    if (reps <= 0 && durationSeconds <= 0) continue;

    const parsedTime = dates.read(startRaw);
    if (!parsedTime) {
      unreadRows += 1;
      continue;
    }
    if (parsedTime.date > today) {
      futureRows += 1;
      continue;
    }

    const rawRpe = parseFiniteNumber(cell(row, cols.idx.rpe));
    const rpe =
      rawRpe !== null && rawRpe >= 1 && rawRpe <= 10
        ? Math.round(rawRpe * 2) / 2
        : undefined;

    const endParsed = dates.read(cell(row, cols.idx.end));
    const title = stripFormulaPrefix(cell(row, cols.idx.title));
    const workoutKey =
      cols.source === "tropos"
        ? parsedTime.date
        : `${parsedTime.date}|${startRaw.trim()}|${title}`;

    rawSets.push({
      workoutKey,
      date: parsedTime.date,
      startedAtMs: parsedTime.ms,
      endedAtMs: endParsed?.ms ?? null,
      title,
      workoutNotes: stripFormulaPrefix(cell(row, cols.idx.workoutNotes)),
      durationMinutes: parseDurationMinutes(cell(row, cols.idx.duration)),
      exerciseName: rawExercise,
      exerciseNotes: stripFormulaPrefix(cell(row, cols.idx.exerciseNotes)),
      setNumber: parseFiniteNumber(cell(row, cols.idx.setNumber)),
      weightKg,
      reps,
      durationSeconds,
      setType,
      rpe,
    });
  }

  if (rawSets.length === 0) {
    throw new WorkoutCsvImportError(
      "CSV_NO_WORKOUTS",
      nothingFound("No completed lifting sets were found in this CSV file.", {
        futureRows,
        unreadRows,
      })
    );
  }

  // Group rows into workouts preserving first-seen order.
  const grouped = new Map<string, RawSetRow[]>();
  for (const s of rawSets) {
    const existing = grouped.get(s.workoutKey);
    if (existing) existing.push(s);
    else grouped.set(s.workoutKey, [s]);
  }

  const bodyweightKg =
    options.weightKg && options.weightKg > 0 ? options.weightKg : 75;

  const workouts: ParsedCsvWorkout[] = [];
  const idsSeen = new Map<string, number>();

  for (const rowsInWorkout of grouped.values()) {
    const first = rowsInWorkout[0];

    // Group exercises sequentially within the workout so repeated exercise names
    // in the same session merge into one WorkoutExercise in order of appearance.
    const exerciseMap = new Map<
      string,
      {
        matched: ReturnType<typeof matchCatalogExercise>;
        sets: WorkoutSet[];
        starts: number[];
        lastNumber: number | null;
        timedCount: number;
        notes: string;
      }
    >();

    for (const r of rowsInWorkout) {
      const matched = matchCatalogExercise(r.exerciseName);
      let entry = exerciseMap.get(matched.exerciseId);
      if (!entry) {
        entry = {
          matched,
          sets: [],
          starts: [0],
          lastNumber: null,
          timedCount: 0,
          notes: r.exerciseNotes,
        };
        exerciseMap.set(matched.exerciseId, entry);
      } else if (!entry.notes && r.exerciseNotes) {
        entry.notes = r.exerciseNotes;
      }
      // Counted from 1 again: the lift was done once more that day.
      if (
        r.setNumber !== null &&
        entry.lastNumber !== null &&
        r.setNumber <= entry.lastNumber
      )
        entry.starts.push(entry.sets.length);
      entry.lastNumber = r.setNumber;

      const isTimed = r.reps === 0 && r.durationSeconds > 0;
      if (isTimed) entry.timedCount++;

      const setObj: WorkoutSet = {
        setNumber: entry.sets.length + 1,
        reps: isTimed ? r.durationSeconds : r.reps,
        weightKg: r.weightKg,
        type: r.setType,
        ...(r.rpe !== undefined ? { rpe: r.rpe } : {}),
      };
      entry.sets.push(setObj);
    }

    const minutes =
      first.durationMinutes ??
      (first.endedAtMs !== null && first.endedAtMs > first.startedAtMs
        ? Math.max(
            1,
            Math.round((first.endedAtMs - first.startedAtMs) / 60_000)
          )
        : null);

    const exercises: WorkoutExercise[] = [];
    for (const entry of exerciseMap.values()) {
      const allTimed = entry.timedCount === entry.sets.length;
      exercises.push({
        exerciseId: entry.matched.exerciseId,
        exerciseName: entry.matched.exerciseName,
        category: entry.matched.category,
        ...(allTimed ? { repUnit: "seconds" as const } : {}),
        ...(entry.notes ? { notes: entry.notes } : {}),
        sets: entry.sets,
        caloriesBurned: 0,
      });
    }

    const sourceLabel =
      cols.source === "hevy"
        ? "Hevy"
        : cols.source === "strong"
          ? "Strong"
          : "CSV";
    const noteParts = [first.title, first.workoutNotes].filter(Boolean);
    const notes =
      noteParts.length > 0
        ? noteParts.join(" · ")
        : `Imported from ${sourceLabel}`;

    const workout = csvWorkout(cols.source, bodyweightKg, {
      date: first.date,
      startedAtMs: first.startedAtMs,
      title: first.title,
      notes,
      minutes,
      exercises,
    });
    workout.sessionStarts = Object.fromEntries(
      [...exerciseMap].map(([id, { starts }]) => [id, starts])
    );
    // The same session twice in a day is two workouts, not one saved twice.
    const seen = idsSeen.get(workout.importId) ?? 0;
    idsSeen.set(workout.importId, seen + 1);
    if (seen > 0)
      workout.importId = `csv-${fnv1a32(`${workout.importId}|${seen}`)}`;
    workouts.push(workout);
  }

  return {
    source: cols.source,
    workouts,
    totalSets: rawSets.length,
    futureRows,
    unreadRows,
    dateOrderFrom: dates.orderFrom,
  };
}

/** One key for an exercise, however it was named when it was saved. */
const exerciseKey = (exercise: { exerciseName?: string }) =>
  matchCatalogExercise(exercise.exerciseName ?? "").exerciseId;

type Session = Pick<ParsedCsvWorkout, "date" | "exercises">;

/** The day, the exercises and the reps of every set. Not the weights, which
 *  round differently from a file in pounds and one in kilograms. */
function sessionKey({ date, exercises }: Session): string {
  const parts = exercises.map(
    (ex) =>
      `${exerciseKey(ex)}:${(ex.sets ?? []).map((set) => set.reps).join(",")}`
  );
  return `${date}|${parts.sort().join(";")}`;
}

/** A set as the file writes it, which is how a saved one is told from it. */
const setKey = (set: { weightKg?: number; reps?: number }) =>
  `${roundWeightKg(Number(set.weightKg) || 0)}x${Math.round(Number(set.reps) || 0)}`;

/**
 * The sessions of a lift in a day of a Tropos file that the account does not
 * hold, `held` being every set of it saved that day (`setKey`). One whose
 * sets are all there is here. Where some of `held` is left over, the lift
 * was changed since or is another one, and adding the file's beside it would
 * count it twice: none comes in, and `different` says so.
 */
function sessionsNotIn(
  sets: readonly WorkoutSet[],
  starts: readonly number[],
  held: readonly string[]
): { left: WorkoutSet[]; different: boolean } {
  const sessions = starts.map((start, i) => sets.slice(start, starts[i + 1]));
  const missing = new Set(sessions);
  let unclaimed = [...held];
  // The longest first, so a short session never takes a longer one's sets.
  for (const session of [...sessions].sort((a, b) => b.length - a.length)) {
    const rest = [...unclaimed];
    const here = session.every((set) => {
      const at = rest.indexOf(setKey(set));
      if (at !== -1) rest.splice(at, 1);
      return at !== -1;
    });
    if (!here) continue;
    unclaimed = rest;
    missing.delete(session);
  }
  if (missing.size > 0 && unclaimed.length > 0)
    return { left: [], different: true };
  return { left: [...missing].flat(), different: false };
}

/**
 * The workouts of the file the account does not hold yet.
 *
 * Tropos's own export writes a row a set under its day, with nothing to say
 * where one workout ends and the next begins, so a day is compared exercise
 * by exercise (`sessionsNotIn`), and what is left of the day comes in as a
 * workout of its own. Any other app's file has whole sessions, and one is
 * here when a saved workout has the same exercises and reps that day, each
 * saved one standing for one in the file.
 */
function workoutsNotIn(
  source: WorkoutCsvSource,
  workouts: readonly ParsedCsvWorkout[],
  saved: ReadonlyMap<string, DocumentData>,
  bodyweightKg: number
): { fresh: ParsedCsvWorkout[]; alreadyHere: number; different: number } {
  const here: Session[] = [...saved].flatMap(
    ([id, data]) => parseSavedWorkout(id, data) ?? []
  );
  const others = workouts.filter((workout) => !saved.has(workout.importId));

  if (source === "tropos") {
    const done = new Map<string, string[]>();
    for (const { date, exercises } of here)
      for (const ex of exercises) {
        const key = `${date}|${exerciseKey(ex)}`;
        const sets = done.get(key) ?? [];
        for (const set of ex.sets ?? [])
          // One with no reps is not read from a file either.
          if (Math.round(Number(set.reps) || 0) > 0) sets.push(setKey(set));
        done.set(key, sets);
      }
    const fresh: ParsedCsvWorkout[] = [];
    let alreadyHere = workouts.length - others.length;
    let different = 0;
    for (const workout of others) {
      let changed = 0;
      let whole = true;
      const exercises = workout.exercises.flatMap((ex) => {
        const answer = sessionsNotIn(
          ex.sets,
          workout.sessionStarts?.[ex.exerciseId] ?? [0],
          done.get(`${workout.date}|${exerciseKey(ex)}`) ?? []
        );
        if (answer.different) changed += 1;
        if (answer.left.length < ex.sets.length) whole = false;
        return answer.left.length === 0
          ? []
          : [
              {
                ...ex,
                sets: answer.left.map((set, i) => ({
                  ...set,
                  setNumber: i + 1,
                })),
              },
            ];
      });
      different += changed;
      if (exercises.length > 0)
        fresh.push(
          whole
            ? workout
            : csvWorkout(source, bodyweightKg, {
                ...workout,
                minutes: null,
                exercises,
              })
        );
      else if (changed === 0) alreadyHere += 1;
    }
    return { fresh, alreadyHere, different };
  }

  const held = heldOnce(here.map(sessionKey));
  // First the ones an earlier import of this file saved, each under its own
  // id, so what `held` has left stands for the others.
  for (const workout of workouts)
    if (saved.has(workout.importId)) held(sessionKey(workout));
  const fresh = others.filter((workout) => !held(sessionKey(workout)));
  return {
    fresh,
    alreadyHere: workouts.length - fresh.length,
    different: 0,
  };
}

/**
 * Parses a Hevy, Strong, or Tropos workout CSV and queues its workouts
 * durably into `users/{uid}/workouts/{importId}`: the newest
 * `MAX_IMPORTED_WORKOUTS` of the ones the account does not hold yet.
 */
export async function importWorkoutsCsv(
  uid: string,
  csvText: string,
  options: ParseWorkoutCsvOptions = {}
): Promise<ImportedWorkoutsSummary> {
  const parsed = parseWorkoutsCsv(csvText, options);
  const explicitWeight = !!(options.weightKg && options.weightKg > 0);
  const bodyweightKg = explicitWeight ? options.weightKg! : 75;

  const all = [...parsed.workouts].sort(
    (a, b) => a.startedAtMs - b.startedAtMs
  );
  const from = all[0].date;
  const to = all[all.length - 1].date;
  const { fresh, alreadyHere, different } = workoutsNotIn(
    parsed.source,
    all,
    await accountDocs(uid, "workouts", { from, to }),
    bodyweightKg
  );
  const workouts = fresh.slice(-MAX_IMPORTED_WORKOUTS);
  const writes: BulkImportEntry[] = [];

  for (const w of workouts) {
    const docData: Record<string, unknown> = {
      date: w.date,
      exercises: w.exercises,
      totalCalories: w.totalCalories,
      totalVolume: w.totalVolume,
      durationMinutes: w.durationMinutes,
      notes: w.notes,
      burnContext: { bodyweightKg, inferred: !explicitWeight },
      createdAt: Timestamp.fromMillis(w.startedAtMs),
    };

    writes.push({
      collectionPath: `users/${uid}/workouts`,
      docId: w.importId,
      data: docData,
    });
  }

  await commitBulkImportWrites(uid, writes, options.onProgress);

  const earliestDate = workouts[0]?.date ?? from;
  const latestDate = workouts.at(-1)?.date ?? to;
  return {
    source: parsed.source,
    importedCount: workouts.length,
    newCount: fresh.length,
    alreadyHere,
    different,
    futureRows: parsed.futureRows,
    unreadRows: parsed.unreadRows,
    ...(parsed.dateOrderFrom === "region"
      ? { readAs: { from: earliestDate, to: latestDate } }
      : {}),
    totalSets: workouts.reduce((n, workout) => n + workout.setCount, 0),
    earliestDate,
    latestDate,
  };
}
