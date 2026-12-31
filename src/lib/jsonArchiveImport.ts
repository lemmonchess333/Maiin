/**
 * Restoring a Tropos backup (`exportBackupJson` in `src/lib/export.ts`).
 *
 * Each record goes back under the id it had. One that is in the account
 * already is left as it is, so choosing a file twice, or a file older than
 * what is here, adds nothing twice and undoes no later edit.
 *
 * Tape measurements go back only when the person agrees as they restore,
 * each day in a transaction of its own that adds a missing day and never
 * replaces one.
 */
import type { DocumentData } from "firebase/firestore";
import {
  BACKUP_KINDS,
  BACKUP_VERSION,
  MAX_BACKUP_BYTES,
  fromBackupValue,
  type BackupKind,
} from "@/lib/backupFormat";
import {
  commitBulkImportWrites,
  type BulkImportEntry,
  type BulkImportProgress,
} from "@/lib/bulkImportWrite";
import { AccountChangedError } from "@/lib/accountCall";
import {
  commitMeasurement,
  isTapeDay,
  MeasurementConflict,
  readTapeValues,
  type Measurement,
} from "@/lib/bodyMeasurements";
import { localDateString } from "@/lib/dateHelpers";
import { accountDocs } from "@/lib/importExisting";
import { ImportError, type RestoreCounts } from "@/lib/importResult";

export type JsonArchiveImportErrorCode =
  | "ARCHIVE_TOO_LARGE"
  | "ARCHIVE_INVALID_JSON"
  | "ARCHIVE_UNSUPPORTED_SCHEMA"
  | "ARCHIVE_EMPTY"
  | "MEASUREMENTS_FAILED";

export class JsonArchiveImportError extends ImportError {
  readonly code: JsonArchiveImportErrorCode;
  constructor(code: JsonArchiveImportErrorCode, message: string) {
    super(message);
    this.name = "JsonArchiveImportError";
    this.code = code;
  }
}

export interface BackupImportOptions {
  /** Local "YYYY-MM-DD": a weigh-in dated after it is not one. */
  todayKey?: string;
  /** The person agreed to it for this restore. Never read from the file. */
  includeMeasurements?: boolean;
  /** Optional progress callback as write batches commit. */
  onProgress?: (progress: BulkImportProgress) => void;
}

export interface ParsedBackup {
  kinds: { kind: BackupKind; records: Map<string, DocumentData> }[];
  /** Records the app could not show if they were put back. */
  unread: number;
  /** One a day, for the person to agree to. */
  measurements: Pick<Measurement, "date" | "cm">[];
  /** Tape check-ins that are not a day's figures, or a day told twice. */
  unreadMeasurements: number;
}

/** An id Firestore takes for a document of this collection: a slash would
 *  be a path to another one. */
const isDocId = (id: unknown): id is string =>
  typeof id === "string" &&
  id.length > 0 &&
  id.length <= 200 &&
  !id.includes("/") &&
  !/^(\.{1,2}|__.*__)$/.test(id);

function recordOf(
  kind: BackupKind,
  raw: unknown,
  today: string
): [string, DocumentData] | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { id, ...fields } = raw as Record<string, unknown>;
  if (!isDocId(id)) return null;
  const data = fromBackupValue(fields) as DocumentData;
  for (const field of kind.drops ?? []) delete data[field];
  try {
    return kind.readable(id, data, today) ? [id, data] : null;
  } catch {
    return null;
  }
}

function measurementsOf(
  raw: unknown,
  today: string
): Pick<ParsedBackup, "measurements" | "unreadMeasurements"> {
  const list: unknown[] = Array.isArray(raw) ? raw : [];
  const days = new Map<string, Measurement["cm"]>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const { date, cm } = item as Record<string, unknown>;
    const values = readTapeValues(cm);
    if (values && isTapeDay(date) && date <= today) days.set(date, values);
  }
  return {
    measurements: [...days].map(([date, cm]) => ({ date, cm })),
    unreadMeasurements: list.length - days.size,
  };
}

/** Reads a backup file's text into the records that can be put back. */
export function parseBackupJson(
  jsonText: string,
  today: string = localDateString()
): ParsedBackup {
  if (jsonText.length > MAX_BACKUP_BYTES) {
    throw new JsonArchiveImportError(
      "ARCHIVE_TOO_LARGE",
      "This backup file is too large to import."
    );
  }

  let root: unknown;
  try {
    root = JSON.parse(jsonText.replace(/^\uFEFF/, ""));
  } catch {
    throw new JsonArchiveImportError(
      "ARCHIVE_INVALID_JSON",
      "This file isn’t a valid JSON backup."
    );
  }

  if (!root || typeof root !== "object" || !("schemaVersion" in root)) {
    throw new JsonArchiveImportError(
      "ARCHIVE_UNSUPPORTED_SCHEMA",
      "This file isn’t a Tropos backup."
    );
  }
  if (root.schemaVersion !== BACKUP_VERSION) {
    throw new JsonArchiveImportError(
      "ARCHIVE_UNSUPPORTED_SCHEMA",
      "This backup is from another version of Tropos. Export a new one and try again."
    );
  }

  let unread = 0;
  const kinds = BACKUP_KINDS.map((kind) => {
    const list = (root as Record<string, unknown>)[kind.collection];
    const records = new Map<string, DocumentData>();
    for (const raw of Array.isArray(list) ? list : []) {
      const record = recordOf(kind, raw, today);
      if (record) records.set(...record);
      else unread += 1;
    }
    return { kind, records };
  });

  const tape = measurementsOf(
    (root as Record<string, unknown>).measurements,
    today
  );

  if (
    tape.measurements.length === 0 &&
    kinds.every(({ records }) => records.size === 0)
  ) {
    throw new JsonArchiveImportError(
      "ARCHIVE_EMPTY",
      "There’s nothing in this backup to restore."
    );
  }
  return { kinds, unread, ...tape };
}

/** Puts back every record of a backup the account does not hold. */
export async function importBackupJson(
  uid: string,
  jsonText: string,
  options: BackupImportOptions = {}
): Promise<RestoreCounts> {
  return restoreBackup(
    uid,
    parseBackupJson(jsonText, options.todayKey),
    options
  );
}

/** Puts back the backup the person was shown, without reading it again. */
export async function restoreBackup(
  uid: string,
  { kinds, unread, measurements, unreadMeasurements }: ParsedBackup,
  { includeMeasurements = false, onProgress }: BackupImportOptions = {}
): Promise<RestoreCounts> {
  const writes: BulkImportEntry[] = [];
  let alreadyHere = 0;

  const accounts = await Promise.all(
    kinds.map(({ kind, records }) =>
      records.size > 0
        ? accountDocs(uid, kind.collection)
        : new Map<string, DocumentData>()
    )
  );
  kinds.forEach(({ kind, records }, index) => {
    const here = accounts[index];
    for (const [id, data] of records) {
      const saved = here.get(id);
      if (saved && !kind.removed?.(saved)) {
        alreadyHere += 1;
        continue;
      }
      writes.push({
        collectionPath: `users/${uid}/${kind.collection}`,
        docId: id,
        data: kind.unpack?.(data, uid, here, id) ?? data,
        ...(saved ? { merge: true } : {}),
      });
    }
  });

  // Before the rest, which goes to the phone's queue when the line drops:
  // a measurement is saved with the agreement read back, or not at all.
  const days = includeMeasurements ? measurements : [];
  const total = days.length + writes.length;
  let added = 0;
  for (const [index, { date, cm }] of days.entries()) {
    try {
      await commitMeasurement(uid, date, null, { cm, agreed: true });
      added += 1;
    } catch (err) {
      if (err instanceof AccountChangedError) throw err;
      if (!(err instanceof MeasurementConflict))
        throw new JsonArchiveImportError(
          "MEASUREMENTS_FAILED",
          "Couldn’t finish restoring your measurements. Check your connection and your health agreement, then try again. Nothing will be added twice."
        );
      alreadyHere += 1;
    }
    onProgress?.({ written: index + 1, total });
  }

  await commitBulkImportWrites(uid, writes, ({ written }) =>
    onProgress?.({ written: days.length + written, total })
  );
  return {
    restored: added + writes.length,
    alreadyHere,
    unread: unread + (includeMeasurements ? unreadMeasurements : 0),
    ...(!includeMeasurements && measurements.length > 0
      ? { notAgreed: measurements.length }
      : {}),
  };
}
