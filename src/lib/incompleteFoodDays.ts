import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { safeMerge } from "@/lib/offlineQueue";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";

const SETTINGS_DOC_ID = "incompleteFoodDays";
const KEEP_DAYS = 60;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMPTY_DATES: ReadonlySet<string> = new Set();

interface StoreEntry {
  dates: ReadonlySet<string>;
  listeners: Set<() => void>;
  stop: () => void;
}

const entries = new Map<string, StoreEntry>();

function parseDates(raw: unknown): Set<string> {
  if (!raw || typeof raw !== "object") return new Set();
  const list = (raw as { dates?: unknown }).dates;
  if (!Array.isArray(list)) return new Set();
  const valid = new Set<string>();
  for (const item of list) {
    if (typeof item === "string" && DATE_KEY_RE.test(item)) valid.add(item);
  }
  return valid;
}

function publishDates(uid: string, next: ReadonlySet<string>): void {
  const entry = entries.get(uid);
  if (!entry) return;
  entry.dates = next;
  entry.listeners.forEach((notify) => notify());
}

export function getIncompleteFoodDaysSnapshot(
  uid: string
): ReadonlySet<string> {
  return entries.get(uid)?.dates ?? EMPTY_DATES;
}

export function subscribeIncompleteFoodDays(
  uid: string,
  notify: () => void
): () => void {
  let entry = entries.get(uid);
  if (!entry) {
    entry = { dates: EMPTY_DATES, listeners: new Set(), stop: () => {} };
    entries.set(uid, entry);
    const owner = entry;
    let live = true;
    if (typeof doc === "function" && typeof onSnapshot === "function") {
      try {
        const stopSnapshot = onSnapshot(
          doc(db, "users", uid, "settings", SETTINGS_DOC_ID),
          (snapshot) => {
            if (!live) return;
            owner.dates = snapshot.exists()
              ? parseDates(snapshot.data())
              : EMPTY_DATES;
            owner.listeners.forEach((listener) => listener());
          },
          () => {
            if (!live) return;
            owner.dates = EMPTY_DATES;
            owner.listeners.forEach((listener) => listener());
          }
        );
        owner.stop = () => {
          live = false;
          stopSnapshot();
        };
      } catch {
        owner.stop = () => {
          live = false;
        };
      }
    }
  }
  entry.listeners.add(notify);
  const owner = entry;
  return () => {
    owner.listeners.delete(notify);
    if (!owner.listeners.size) {
      owner.stop();
      entries.delete(uid);
    }
  };
}

/**
 * Marks or unmarks a food diary day as partial so Adaptive TDEE leaves that
 * day's calories out of expenditure learning while keeping every logged meal
 * intact in the diary. Stored at `users/{uid}/settings/incompleteFoodDays`
 * (owner-writable under existing Firestore rules, offline-queued via safeMerge).
 */
export async function setFoodDayIncomplete(
  uid: string,
  dateKey: string,
  incomplete: boolean,
  todayKey: string
): Promise<void> {
  const cutoff = localDateString(
    addLocalDays(parseLocalDate(todayKey), -KEEP_DAYS)
  );
  const previous = getIncompleteFoodDaysSnapshot(uid);
  const next = new Set<string>();
  for (const existing of previous) {
    if (existing >= cutoff) next.add(existing);
  }
  if (incomplete) next.add(dateKey);
  else next.delete(dateKey);
  const sorted = Array.from(next).sort();
  publishDates(uid, new Set(sorted));
  try {
    await safeMerge(db, uid, `users/${uid}/settings`, SETTINGS_DOC_ID, {
      dates: sorted,
    });
  } catch (err) {
    publishDates(uid, previous);
    throw err;
  }
}
