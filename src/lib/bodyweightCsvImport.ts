/**
 * Bodyweight CSV import (Happy Scale, Withings, Renpho, MyFitnessPal,
 * MacroFactor, and Tropos exports — competitive roadmap P1 #7).
 *
 * Parses RFC 4180 CSV (including UTF-8 BOM and European `;` delimiters) with
 * zero external dependencies, normalizes kg / lb / stone weights into kg,
 * collapses multiple readings on the same local day to the latest reading, and
 * queues idempotent date-keyed durable writes into
 * `users/{uid}/bodyweightLogs/{YYYY-MM-DD}` so Trend Weight and Adaptive TDEE
 * warm up immediately from existing history.
 *
 * A day someone weighed in on in Tropos keeps their own weigh-in; a day an
 * earlier import filled takes the file's.
 */
import { Timestamp } from "firebase/firestore";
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
import { accountDocs } from "@/lib/importExisting";
import {
  ImportError,
  nothingFound,
  type ImportCounts,
} from "@/lib/importResult";
import {
  lbToKg,
  stonePoundsToKg,
  type BodyWeightUnit,
} from "@/lib/weightUnits";

export const MAX_BODYWEIGHT_CSV_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORTED_WEIGH_INS = 1500;
const MIN_WEIGHT_KG = 20;
const MAX_WEIGHT_KG = 350;
/** Two weigh-ins this close say the same weight: a file writes it to a tenth
 *  of a kilo or a pound. */
const SAME_WEIGHT_KG = 0.051;

export type BodyweightCsvImportErrorCode =
  "CSV_TOO_LARGE" | "CSV_EMPTY" | "CSV_UNRECOGNIZED_FORMAT" | "CSV_NO_ENTRIES";

export class BodyweightCsvImportError extends ImportError {
  readonly code: BodyweightCsvImportErrorCode;
  constructor(code: BodyweightCsvImportErrorCode, message: string) {
    super(message);
    this.name = "BodyweightCsvImportError";
    this.code = code;
  }
}

export interface ParseBodyweightCsvOptions extends ImportDateOptions {
  /** Fallback unit when neither header nor value specifies kg/lb/st. */
  defaultWeightUnit?: BodyWeightUnit;
  /** Optional progress callback as write batches commit. */
  onProgress?: (progress: BulkImportProgress) => void;
}

export interface ParsedBodyweightEntry {
  date: string;
  weightKg: number;
  timestampMs: number;
}

export interface ParsedBodyweightCsvResult {
  /** One a day, oldest first. */
  entries: ParsedBodyweightEntry[];
  earliestDate: string;
  latestDate: string;
  /** Weigh-ins left out because they are dated after today. */
  futureRows: number;
  /** Weigh-ins left out because their date could not be read. */
  unreadRows: number;
  dateOrderFrom: DateOrderSource;
}

export interface ImportedBodyweightSummary extends ImportCounts {
  earliestDate: string;
  latestDate: string;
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

type DetectedWeightUnit = "kg" | "lbs" | "stone";

function unitFromHeader(header: string): DetectedWeightUnit | null {
  const h = header.toLowerCase();
  if (/\b(lbs?|pounds?)\b|\(lbs?\)|_lbs?$/.test(h)) return "lbs";
  if (/\b(kg|kilograms?)\b|\(kg\)|_kg$/.test(h)) return "kg";
  if (/\b(st|stone)\b|\(st\)|_st$/.test(h)) return "stone";
  return null;
}

function parseWeightToKg(
  raw: string,
  fallbackUnit: DetectedWeightUnit
): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Stone + pounds e.g. "11 st 10 lb" or "11st 10.5lb"
  const stoneMatch =
    /^(\d+(?:[.,]\d+)?)\s*(?:st|stone)\s*(\d+(?:[.,]\d+)?)?\s*(?:lbs?|pounds?)?$/i.exec(
      trimmed
    );
  if (stoneMatch) {
    const st = Number(stoneMatch[1].replace(",", "."));
    const lb = stoneMatch[2] ? Number(stoneMatch[2].replace(",", ".")) : 0;
    const kg = stonePoundsToKg(st, lb);
    return Number.isFinite(kg) && kg >= MIN_WEIGHT_KG && kg <= MAX_WEIGHT_KG
      ? Math.round(kg * 100) / 100
      : null;
  }

  // Value with optional inline unit e.g. "75.4 kg", "166.2 lb", "75,4"
  const numMatch =
    /^(\d+(?:[.,]\d+)?)\s*(kg|kilograms?|lbs?|pounds?|st|stone)?$/i.exec(
      trimmed
    );
  if (!numMatch) return null;
  const amount = Number(numMatch[1].replace(",", "."));
  if (!Number.isFinite(amount)) return null;

  const inlineUnit = numMatch[2]?.toLowerCase();
  let unit: DetectedWeightUnit = fallbackUnit;
  if (inlineUnit) {
    if (inlineUnit.startsWith("lb") || inlineUnit.startsWith("pound")) {
      unit = "lbs";
    } else if (inlineUnit.startsWith("kg") || inlineUnit.startsWith("kilo")) {
      unit = "kg";
    } else if (inlineUnit.startsWith("st")) {
      unit = "stone";
    }
  }

  const kg =
    unit === "lbs"
      ? lbToKg(amount)
      : unit === "stone"
        ? stonePoundsToKg(amount, 0)
        : amount;

  if (!Number.isFinite(kg) || kg < MIN_WEIGHT_KG || kg > MAX_WEIGHT_KG) {
    return null;
  }
  return Math.round(kg * 100) / 100;
}

interface WeightColumns {
  dateIdx: number;
  weightIdx: number;
  unit: DetectedWeightUnit;
}

function detectColumns(
  headerRow: string[],
  defaultUnit: DetectedWeightUnit
): WeightColumns | null {
  const norm = headerRow.map((h) => h.trim().toLowerCase());

  let dateIdx = -1;
  for (let i = 0; i < norm.length; i++) {
    const h = norm[i];
    if (
      h === "date" ||
      h === "time of measurement" ||
      h === "timestamp" ||
      h === "measured at" ||
      h === "day" ||
      h.startsWith("date ") ||
      h.startsWith("date(")
    ) {
      dateIdx = i;
      break;
    }
  }

  let weightIdx = -1;
  for (let i = 0; i < norm.length; i++) {
    const h = norm[i];
    // Skip derived columns like "moving_average", "trend weight", "fat mass",
    // "muscle weight", "bone weight", "water weight", "target weight".
    if (
      /trend|moving|average|avg|goal|target|fat|muscle|bone|water|lean|diff|change|delta/.test(
        h
      )
    ) {
      continue;
    }
    if (
      h === "weight" ||
      h === "body weight" ||
      h === "bodyweight" ||
      h === "scale weight" ||
      /^weight\s*\(/.test(h) ||
      /^weight[_ ]?(kg|lbs?|st)$/.test(h) ||
      /^body\s*weight\s*\(/.test(h) ||
      /^scale\s*weight\s*\(/.test(h)
    ) {
      weightIdx = i;
      break;
    }
  }

  if (dateIdx === -1 || weightIdx === -1) return null;

  const headerUnit = unitFromHeader(headerRow[weightIdx]);
  return {
    dateIdx,
    weightIdx,
    unit: headerUnit ?? defaultUnit,
  };
}

/**
 * Pure parser: extracts deduplicated, validated local-day bodyweight entries
 * sorted ascending by date.
 */
export function parseBodyweightCsv(
  csvText: string,
  options: ParseBodyweightCsvOptions = {}
): ParsedBodyweightCsvResult {
  if (csvText.length > MAX_BODYWEIGHT_CSV_BYTES) {
    throw new BodyweightCsvImportError(
      "CSV_TOO_LARGE",
      "This file is too large to import."
    );
  }

  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    throw new BodyweightCsvImportError(
      "CSV_EMPTY",
      "This CSV file doesn’t contain any weigh-ins."
    );
  }

  const fallbackUnit: DetectedWeightUnit =
    options.defaultWeightUnit === "st"
      ? "stone"
      : (options.defaultWeightUnit ?? "kg");
  const cols = detectColumns(rows[0], fallbackUnit);
  if (!cols) {
    throw new BodyweightCsvImportError(
      "CSV_UNRECOGNIZED_FORMAT",
      "Couldn’t recognise this CSV format. Export weigh-ins from Happy Scale, Withings, Renpho or Tropos and try again."
    );
  }

  const today = options.todayKey ?? localDateString();
  const byDate = new Map<string, ParsedBodyweightEntry>();
  let futureRows = 0;
  let unreadRows = 0;

  const weighIns = rows.slice(1).flatMap((row) => {
    const weightKg = parseWeightToKg(row[cols.weightIdx] ?? "", cols.unit);
    const written = (row[cols.dateIdx] ?? "").trim();
    return weightKg === null || !written ? [] : [{ written, weightKg }];
  });
  const dates = importDateReader(
    weighIns.map(({ written }) => written),
    options
  );

  for (const { written, weightKg } of weighIns) {
    const parsedDate = dates.read(written);
    if (!parsedDate) {
      unreadRows += 1;
      continue;
    }
    if (parsedDate.date > today) {
      futureRows += 1;
      continue;
    }

    const existing = byDate.get(parsedDate.date);
    if (!existing || parsedDate.ms >= existing.timestampMs) {
      byDate.set(parsedDate.date, {
        date: parsedDate.date,
        weightKg,
        timestampMs: parsedDate.ms,
      });
    }
  }

  if (byDate.size === 0) {
    throw new BodyweightCsvImportError(
      "CSV_NO_ENTRIES",
      nothingFound("No valid weigh-ins were found in this CSV file.", {
        futureRows,
        unreadRows,
      })
    );
  }

  const entries = [...byDate.values()].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  return {
    entries,
    earliestDate: entries[0].date,
    latestDate: entries[entries.length - 1].date,
    futureRows,
    unreadRows,
    dateOrderFrom: dates.orderFrom,
  };
}

/**
 * Parses a bodyweight CSV and queues idempotent date-keyed durable writes
 * into `users/{uid}/bodyweightLogs/{YYYY-MM-DD}`: the newest
 * `MAX_IMPORTED_WEIGH_INS` of the days it would change.
 */
export async function importBodyweightCsv(
  uid: string,
  csvText: string,
  options: ParseBodyweightCsvOptions = {}
): Promise<ImportedBodyweightSummary> {
  const parsed = parseBodyweightCsv(csvText, options);
  const saved = await accountDocs(uid, "bodyweightLogs", {
    from: parsed.earliestDate,
    to: parsed.latestDate,
  });
  const fresh: ParsedBodyweightEntry[] = [];
  let different = 0;
  for (const entry of parsed.entries) {
    const log = saved.get(entry.date);
    const apart = log ? Math.abs(log.weight - entry.weightKg) : Infinity;
    // Under a hundredth of a kilo apart is the same weight, rounded.
    if (!log || (log.source === "import" && !(apart < 0.01))) fresh.push(entry);
    else if (!(apart <= SAME_WEIGHT_KG)) different += 1;
  }
  const entries = fresh.slice(-MAX_IMPORTED_WEIGH_INS);

  const writes: BulkImportEntry[] = entries.map((entry) => {
    const ts = Timestamp.fromMillis(entry.timestampMs);
    return {
      collectionPath: `users/${uid}/bodyweightLogs`,
      docId: entry.date,
      merge: true,
      data: {
        date: entry.date,
        weight: entry.weightKg,
        source: "import",
        createdAt: ts,
        updatedAt: ts,
      },
    };
  });

  await commitBulkImportWrites(uid, writes, options.onProgress);

  const earliestDate = entries[0]?.date ?? parsed.earliestDate;
  const latestDate = entries.at(-1)?.date ?? parsed.latestDate;
  return {
    importedCount: entries.length,
    newCount: fresh.length,
    alreadyHere: parsed.entries.length - fresh.length - different,
    different,
    futureRows: parsed.futureRows,
    unreadRows: parsed.unreadRows,
    ...(parsed.dateOrderFrom === "region"
      ? { readAs: { from: earliestDate, to: latestDate } }
      : {}),
    earliestDate,
    latestDate,
  };
}
