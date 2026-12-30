/**
 * Restoring a Tropos backup (`exportBackupJson` in `src/lib/export.ts`).
 *
 * Each record goes back under the id it had. One that is in the account
 * already is left as it is, so choosing a file twice, or a file older than
 * what is here, adds nothing twice and undoes no later edit.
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
import { localDateString } from "@/lib/dateHelpers";
import { accountDocs } from "@/lib/importExisting";
import { ImportError, type RestoreCounts } from "@/lib/importResult";

export type JsonArchiveImportErrorCode =
  | "ARCHIVE_TOO_LARGE"
  | "ARCHIVE_INVALID_JSON"
  | "ARCHIVE_UNSUPPORTED_SCHEMA"
  | "ARCHIVE_EMPTY";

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
  /** Optional progress callback as write batches commit. */
  onProgress?: (progress: BulkImportProgress) => void;
}

export interface ParsedBackup {
  kinds: { kind: BackupKind; records: Map<string, DocumentData> }[];
  /** Records the app could not show if they were put back. */
  unread: number;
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

  if (kinds.every(({ records }) => records.size === 0)) {
    throw new JsonArchiveImportError(
      "ARCHIVE_EMPTY",
      "There’s nothing in this backup to restore."
    );
  }
  return { kinds, unread };
}

/** Puts back every record of a backup the account does not hold. */
export async function importBackupJson(
  uid: string,
  jsonText: string,
  { todayKey, onProgress }: BackupImportOptions = {}
): Promise<RestoreCounts> {
  const { kinds, unread } = parseBackupJson(jsonText, todayKey);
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

  await commitBulkImportWrites(uid, writes, onProgress);
  return { restored: writes.length, alreadyHere, unread };
}
