/**
 * Persistent per-exercise setup cues (Strong / Hevy / RP Hypertrophy pattern).
 *
 * Separates permanent equipment setup cues ("Seat 4, pin 7, narrow grip") from
 * ephemeral session observations ("Right shoulder felt tight today") so machine
 * settings stay pinned every week without getting overwritten by session notes.
 *
 * Stored per-uid on device (zero extra Firestore reads).
 */
import { readString, writeString } from "@/lib/localStore";

const STORAGE_KEY_BASE = "tropos.lifting.pinnedCues";
const MAX_CUE_LENGTH = 180;
const MAX_ENTRIES = 250;

export function pinnedCuesStorageKey(uid: string | null | undefined): string {
  return `${uid || "anon"}:${STORAGE_KEY_BASE}`;
}

export function readAllPinnedCues(
  uid: string | null | undefined
): Record<string, string> {
  const raw = readString(pinnedCuesStorageKey(uid));
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) {
        out[k] = v.trim().slice(0, MAX_CUE_LENGTH);
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function readPinnedCue(
  uid: string | null | undefined,
  exerciseId: string | undefined
): string {
  if (!exerciseId) return "";
  return readAllPinnedCues(uid)[exerciseId] ?? "";
}

export function writePinnedCue(
  uid: string | null | undefined,
  exerciseId: string | undefined,
  cue: string
): Record<string, string> {
  if (!exerciseId) return readAllPinnedCues(uid);
  const all = readAllPinnedCues(uid);
  const clean = cue.trim().slice(0, MAX_CUE_LENGTH);
  if (!clean) {
    delete all[exerciseId];
  } else {
    all[exerciseId] = clean;
  }
  // Keep bounded to MAX_ENTRIES (drop oldest keys first if ever exceeded).
  const entries = Object.entries(all);
  const bounded =
    entries.length > MAX_ENTRIES
      ? Object.fromEntries(entries.slice(entries.length - MAX_ENTRIES))
      : all;
  writeString(pinnedCuesStorageKey(uid), JSON.stringify(bounded));
  return bounded;
}
