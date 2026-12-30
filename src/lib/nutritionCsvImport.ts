/**
 * Nutrition / meal CSV import (MyFitnessPal, Cronometer, Lose It!,
 * MacroFactor, and Tropos meal CSV exports).
 *
 * Zero external dependencies: RFC 4180 CSV parser (comma / semicolon / tab,
 * BOM stripping, quoted fields, comma decimal support), deterministic
 * idempotent meal IDs (`csv-<hash>`), and durable writes through
 * `queueDurableWrite` + `flushQueue`.
 */
import { Timestamp, type DocumentData } from "firebase/firestore";
import {
  commitBulkImportWrites,
  type BulkImportEntry,
  type BulkImportProgress,
} from "@/lib/bulkImportWrite";
import { localDateString, parseLocalDate } from "@/lib/dateHelpers";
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
import { isActiveMealDoc } from "@/lib/mealTotals";

export const MAX_IMPORTED_MEALS = 5000;

export type NutritionCsvImportErrorCode =
  "CSV_EMPTY" | "CSV_UNRECOGNIZED_FORMAT" | "CSV_NO_ENTRIES";

export class NutritionCsvImportError extends ImportError {
  readonly code: NutritionCsvImportErrorCode;
  constructor(code: NutritionCsvImportErrorCode, message: string) {
    super(message);
    this.name = "NutritionCsvImportError";
    this.code = code;
  }
}

export interface ParseNutritionCsvOptions extends ImportDateOptions {
  /** Optional progress callback as write batches commit. */
  onProgress?: (progress: BulkImportProgress) => void;
}

export interface ParsedMealRecord {
  docId: string;
  date: string;
  data: {
    date: string;
    foodName: string;
    items: {
      name: string;
      portionSize: string;
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
    }[];
    totalCalories: number;
    totalProtein: number;
    totalCarbs: number;
    totalFat: number;
    source: "import";
    createdAt: Timestamp;
  };
}

export interface ParsedNutritionCsv {
  /** In the file's order. */
  meals: ParsedMealRecord[];
  /** Meals left out because they are dated after today. */
  futureRows: number;
  /** Meals left out because their date could not be read. */
  unreadRows: number;
  dateOrderFrom: DateOrderSource;
}

export interface ImportedNutritionCsvSummary extends ImportCounts {
  earliestDate: string;
  latestDate: string;
}

function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function detectDelimiter(headerLine: string): string {
  const candidates = [",", ";", "\t"];
  let best = ",";
  let bestCount = -1;
  for (const delim of candidates) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < headerLine.length; i++) {
      const ch = headerLine[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (!inQuotes && ch === delim) count++;
    }
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

function parseCsvRows(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, "").trim();
  if (!text) return [];
  const firstNewline = text.search(/\r?\n/);
  const firstLine = firstNewline >= 0 ? text.slice(0, firstNewline) : text;
  const delim = detectDelimiter(firstLine);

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
    } else if (ch === delim) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function normalizeHeader(header: string): string {
  return header
    .toLowerCase()
    .replace(/\uFEFF/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseMetricNumber(raw: string | undefined): number {
  if (!raw) return 0;
  let cleaned = raw
    .trim()
    .replace(/(?:kcal|cal|cals|g|grams?)$/i, "")
    .trim();
  if (!cleaned || cleaned === "-" || cleaned === "—") return 0;
  // Support European comma decimals when there is no period (e.g. "42,5").
  if (cleaned.includes(",") && !cleaned.includes(".")) {
    const parts = cleaned.split(",");
    if (parts.length === 2 && parts[1].length <= 2) {
      cleaned = `${parts[0]}.${parts[1]}`;
    } else {
      cleaned = cleaned.replace(/,/g, "");
    }
  } else {
    cleaned = cleaned.replace(/,/g, "");
  }
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Tropos's own export writes a name that starts like a formula with an
 *  apostrophe before it (`csvCell` in `export.ts`). */
function withoutFormulaMark(name: string): string {
  return /^'[\s\p{Cc}]*[=+\-@＝＋－＠]/u.test(name)
    ? name.slice(1).trim()
    : name;
}

const UNNAMED_MEAL = "Imported meal";

const tenth = (grams: number) => Math.round(grams * 10) / 10;

/** What makes two diary entries the same meal: the day, the food and its
 *  figures, to the precision a file is read at. */
function mealKey(
  date: string,
  name: string,
  calories: number,
  ...macros: number[]
): string {
  return [date, name, Math.round(calories), ...macros.map(tenth)].join("|");
}

function savedMealKey(meal: DocumentData): string {
  return mealKey(
    String(meal.date),
    String(meal.foodName ?? "").trim() || UNNAMED_MEAL,
    Number(meal.totalCalories) || 0,
    Number(meal.totalProtein) || 0,
    Number(meal.totalCarbs) || 0,
    Number(meal.totalFat) || 0
  );
}

const noonOf = (day: string) => parseLocalDate(day).setHours(12);

interface ColumnMap {
  dateCol: number;
  nameCol: number;
  mealTypeCol: number;
  caloriesCol: number;
  proteinCol: number;
  carbsCol: number;
  fatCol: number;
}

function resolveColumns(headers: string[]): ColumnMap | null {
  const norm = headers.map(normalizeHeader);
  const findCol = (matchers: RegExp[]): number => {
    for (const re of matchers) {
      const idx = norm.findIndex((h) => re.test(h));
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const dateCol = findCol([
    /^date$/,
    /^day$/,
    /^logged?\s*date$/,
    /^entry\s*date$/,
    /^timestamp$/,
  ]);
  const caloriesCol = findCol([
    /^calories(?:\s*\(kcal\))?$/,
    /^energy(?:\s*\(kcal\))?$/,
    /^kcal$/,
    /^total\s*calories$/,
  ]);
  if (dateCol < 0 || caloriesCol < 0) return null;

  const nameCol = findCol([
    /^food\s*name$/,
    /^meal\s*name$/,
    /^meal$/,
    /^name$/,
    /^item$/,
    /^food$/,
    /^description$/,
  ]);
  const mealTypeCol = findCol([
    /^type$/,
    /^meal\s*type$/,
    /^group$/,
    /^category$/,
  ]);
  const proteinCol = findCol([/^protein(?:\s*\(g\))?$/]);
  const carbsCol = findCol([
    /^carbs?(?:\s*\(g\))?$/,
    /^carbohydrates?(?:\s*\(g\))?$/,
    /^total\s*carbs?(?:\s*\(g\))?$/,
  ]);
  const fatCol = findCol([
    /^fat(?:\s*\(g\))?$/,
    /^total\s*fat(?:\s*\(g\))?$/,
    /^fats?(?:\s*\(g\))?$/,
  ]);

  return {
    dateCol,
    nameCol,
    mealTypeCol: mealTypeCol === nameCol ? -1 : mealTypeCol,
    caloriesCol,
    proteinCol,
    carbsCol,
    fatCol,
  };
}

/**
 * Parses a nutrition CSV (Tropos, MyFitnessPal, Cronometer, Lose It!, or
 * MacroFactor) into validated, deterministically keyed meal documents.
 */
export function parseNutritionCsv(
  csvText: string,
  options: ParseNutritionCsvOptions = {}
): ParsedNutritionCsv {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new NutritionCsvImportError(
      "CSV_EMPTY",
      "This CSV file is empty or only contains headers."
    );
  }

  const cols = resolveColumns(rows[0]);
  if (!cols) {
    throw new NutritionCsvImportError(
      "CSV_UNRECOGNIZED_FORMAT",
      "Couldn’t recognise this nutrition CSV. Export meals from MyFitnessPal, Cronometer, Lose It!, MacroFactor or Tropos and try again."
    );
  }

  const todayKey = options.todayKey ?? localDateString(new Date());
  const dataRows = rows
    .slice(1)
    .filter((row) => (row[cols.dateCol] ?? "").trim() !== "");
  const dates = importDateReader(
    dataRows.map((row) => row[cols.dateCol]),
    options
  );

  const meals: ParsedMealRecord[] = [];
  const seenCounts = new Map<string, number>();
  let futureRows = 0;
  let unreadRows = 0;

  for (const row of dataRows) {
    const calories = Math.round(parseMetricNumber(row[cols.caloriesCol]));
    const protein =
      cols.proteinCol >= 0
        ? Math.round(parseMetricNumber(row[cols.proteinCol]) * 10) / 10
        : 0;
    const carbs =
      cols.carbsCol >= 0
        ? Math.round(parseMetricNumber(row[cols.carbsCol]) * 10) / 10
        : 0;
    const fat =
      cols.fatCol >= 0
        ? Math.round(parseMetricNumber(row[cols.fatCol]) * 10) / 10
        : 0;

    // Skip zero-calorie / zero-macro rows (e.g. water or empty diary placeholders).
    if (calories <= 0 && protein <= 0 && carbs <= 0 && fat <= 0) continue;

    const day = dates.read(row[cols.dateCol]);
    if (!day) {
      unreadRows += 1;
      continue;
    }
    if (day.date > todayKey) {
      futureRows += 1;
      continue;
    }

    const rawName =
      cols.nameCol >= 0
        ? withoutFormulaMark((row[cols.nameCol] ?? "").trim())
        : "";
    const rawType =
      cols.mealTypeCol >= 0 ? (row[cols.mealTypeCol] ?? "").trim() : "";
    const foodName = rawName || rawType || UNNAMED_MEAL;

    const baseKey = `meal|${mealKey(day.date, foodName, calories, protein, carbs, fat)}`;
    const occ = seenCounts.get(baseKey) ?? 0;
    seenCounts.set(baseKey, occ + 1);

    meals.push({
      docId: `csv-${fnv1a32(`${baseKey}|${occ}`)}`,
      date: day.date,
      data: {
        date: day.date,
        foodName,
        items: [
          {
            name: foodName,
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
        createdAt: Timestamp.fromMillis(noonOf(day.date) + occ * 1000),
      },
    });
  }

  if (meals.length === 0) {
    throw new NutritionCsvImportError(
      "CSV_NO_ENTRIES",
      nothingFound("No valid meal entries were found in this CSV.", {
        futureRows,
        unreadRows,
      })
    );
  }

  return { meals, futureRows, unreadRows, dateOrderFrom: dates.orderFrom };
}

/** The meals of the file the diary does not hold yet. A meal is held when
 *  the same food with the same figures is on the same day. */
function mealsNotIn(
  meals: readonly ParsedMealRecord[],
  saved: ReadonlyMap<string, DocumentData>
): ParsedMealRecord[] {
  const inDiary = [...saved].filter(([, meal]) => isActiveMealDoc(meal));
  const held = heldOnce(inDiary.map(([, meal]) => savedMealKey(meal)));
  const ids = new Set(inDiary.map(([id]) => id));
  // First the meals an earlier import of this file saved, each under its own
  // id, so what `held` has left stands for the others.
  for (const meal of meals)
    if (ids.has(meal.docId)) held(savedMealKey(meal.data));
  return meals.filter(
    (meal) => !ids.has(meal.docId) && !held(savedMealKey(meal.data))
  );
}

/**
 * Parses a nutrition CSV and durably queues its meals into
 * `users/{uid}/meals`: the newest `MAX_IMPORTED_MEALS` of the ones the diary
 * does not hold yet.
 */
export async function importNutritionCsv(
  uid: string,
  csvText: string,
  options: ParseNutritionCsvOptions = {}
): Promise<ImportedNutritionCsvSummary> {
  const parsed = parseNutritionCsv(csvText, options);
  // Oldest first, and in the file's order within a day.
  const all = [...parsed.meals].sort((a, b) => a.date.localeCompare(b.date));
  const saved = await accountDocs(uid, "meals", {
    from: all[0].date,
    to: all[all.length - 1].date,
  });
  const fresh = mealsNotIn(all, saved);
  const meals = fresh.slice(-MAX_IMPORTED_MEALS);

  const writes: BulkImportEntry[] = meals.map((meal) => ({
    collectionPath: `users/${uid}/meals`,
    docId: meal.docId,
    // Imported before and since deleted: back into the diary, as Recently
    // deleted puts it back.
    ...(saved.has(meal.docId)
      ? { data: { ...meal.data, deletedAt: null }, merge: true }
      : { data: meal.data }),
  }));

  await commitBulkImportWrites(uid, writes, options.onProgress);

  const { date: earliestDate } = meals[0] ?? all[0];
  const { date: latestDate } = meals.at(-1) ?? all[all.length - 1];
  return {
    importedCount: meals.length,
    newCount: fresh.length,
    alreadyHere: all.length - fresh.length,
    futureRows: parsed.futureRows,
    unreadRows: parsed.unreadRows,
    ...(parsed.dateOrderFrom === "region"
      ? { readAs: { from: earliestDate, to: latestDate } }
      : {}),
    earliestDate,
    latestDate,
  };
}
