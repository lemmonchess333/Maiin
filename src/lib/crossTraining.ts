/**
 * Cross-training aerobic cardio sessions (Strava / Garmin / Runna / COROS pattern).
 *
 * Lets hybrid and recovering runners log non-impact or alternate-modality cardio
 * (Cycling, Swimming, Rowing, Elliptical, SkiErg, Incline Walk / Hike) with
 * Banister/Foster aerobic load credit (AU) that feeds into Tropos's Hybrid
 * Fitness-Fatigue-Form (PMC) model WITHOUT inflating running mileage, pace
 * benchmarks, or shoe wear.
 *
 * Stored per-uid on device (zero extra Firestore reads or schema migrations).
 */
import { useCallback, useSyncExternalStore } from "react";
import { readString, writeString } from "@/lib/localStore";

export const CROSS_TRAINING_SPORTS = [
  "bike",
  "swim",
  "row",
  "elliptical",
  "skierg",
  "walk",
] as const;

export type CrossTrainingSport = (typeof CROSS_TRAINING_SPORTS)[number];
export type CrossTrainingEffort = "easy" | "moderate" | "hard";

export interface CrossTrainingSportMeta {
  id: CrossTrainingSport;
  label: string;
  shortLabel: string;
  /** Aerobic AU conversion relative to Zone 2 easy running (1.0 AU/min). */
  aerobicFactor: number;
  /** MET values by effort tier [easy, moderate, hard]. */
  mets: readonly [number, number, number];
  /** Whether distance is conventionally tracked in metres (swim) vs km/mi. */
  distanceUnit: "km" | "m";
  impactLabel: string;
}

export const CROSS_TRAINING_SPORT_META: Record<
  CrossTrainingSport,
  CrossTrainingSportMeta
> = {
  bike: {
    id: "bike",
    label: "Cycling",
    shortLabel: "Bike",
    aerobicFactor: 0.7,
    mets: [6.5, 8.5, 11.0],
    distanceUnit: "km",
    impactLabel: "Zero impact",
  },
  swim: {
    id: "swim",
    label: "Swimming",
    shortLabel: "Swim",
    aerobicFactor: 0.85,
    mets: [6.0, 8.3, 10.5],
    distanceUnit: "m",
    impactLabel: "Zero impact",
  },
  row: {
    id: "row",
    label: "Rowing",
    shortLabel: "Row",
    aerobicFactor: 0.9,
    mets: [6.0, 8.5, 11.5],
    distanceUnit: "m",
    impactLabel: "Low impact",
  },
  elliptical: {
    id: "elliptical",
    label: "Elliptical",
    shortLabel: "Elliptical",
    aerobicFactor: 0.8,
    mets: [5.0, 7.0, 9.0],
    distanceUnit: "km",
    impactLabel: "Zero impact",
  },
  skierg: {
    id: "skierg",
    label: "SkiErg",
    shortLabel: "SkiErg",
    aerobicFactor: 0.85,
    mets: [6.0, 8.2, 10.8],
    distanceUnit: "m",
    impactLabel: "Zero impact",
  },
  walk: {
    id: "walk",
    label: "Incline walk / hike",
    shortLabel: "Walk",
    aerobicFactor: 0.6,
    mets: [4.5, 6.0, 7.5],
    distanceUnit: "km",
    impactLabel: "Low impact",
  },
};

const EFFORT_MULTIPLIER: Record<CrossTrainingEffort, number> = {
  easy: 0.9,
  moderate: 1.15,
  hard: 1.45,
};

const EFFORT_INDEX: Record<CrossTrainingEffort, 0 | 1 | 2> = {
  easy: 0,
  moderate: 1,
  hard: 2,
};

export interface CrossTrainingSession {
  id: string;
  /** Local "YYYY-MM-DD" date key. */
  date: string;
  sport: CrossTrainingSport;
  durationMin: number;
  effort: CrossTrainingEffort;
  /** Optional distance in metres (stored canonically in m for all sports). */
  distanceM?: number;
  /** Optional average heart rate (bpm). */
  avgHr?: number;
  note?: string;
  createdAtMs: number;
}

export interface CrossTrainingInput {
  date: string;
  sport: CrossTrainingSport;
  durationMin: number;
  effort: CrossTrainingEffort;
  distanceM?: number;
  avgHr?: number;
  note?: string;
}

export interface CrossTrainingWeekSummary {
  sessionCount: number;
  totalMinutes: number;
  totalLoadAU: number;
  runEquivMinutes: number;
  totalCalories: number;
}

const STORAGE_KEY_BASE = "tropos.running.crossTraining";
const MAX_SESSIONS = 180;
const MAX_NOTE_LEN = 140;
const DEFAULT_WEIGHT_KG = 72;

export function crossTrainingStorageKey(
  uid: string | null | undefined
): string {
  return `${uid || "anon"}:${STORAGE_KEY_BASE}`;
}

function isSport(v: unknown): v is CrossTrainingSport {
  return (
    typeof v === "string" &&
    (CROSS_TRAINING_SPORTS as readonly string[]).includes(v)
  );
}

function isEffort(v: unknown): v is CrossTrainingEffort {
  return v === "easy" || v === "moderate" || v === "hard";
}

/**
 * Aerobic arbitrary load units (AU) on the exact same scale as `runLoadAU`
 * (`trainingMonotony.ts`), where 1 minute of Zone 2 easy running = 1.0 AU.
 */
export function crossTrainingLoadAU(
  session: Pick<CrossTrainingSession, "sport" | "durationMin" | "effort">
): number {
  const mins = Number.isFinite(session.durationMin)
    ? Math.max(0, Math.min(600, session.durationMin))
    : 0;
  if (mins <= 0) return 0;
  const meta = CROSS_TRAINING_SPORT_META[session.sport];
  if (!meta) return 0;
  const raw = mins * meta.aerobicFactor * EFFORT_MULTIPLIER[session.effort];
  return Math.round(raw * 10) / 10;
}

/** Equivalent minutes of Zone 2 easy running for quick mental framing. */
export function crossTrainingRunEquivMin(
  session: Pick<CrossTrainingSession, "sport" | "durationMin" | "effort">
): number {
  return Math.round(crossTrainingLoadAU(session));
}

/** Standard MET-based energy estimate (`MET × 3.5 × weightKg / 200 × min`). */
export function estimateCrossTrainingCalories(
  session: Pick<CrossTrainingSession, "sport" | "durationMin" | "effort">,
  weightKg?: number | null
): number {
  const mins = Number.isFinite(session.durationMin)
    ? Math.max(0, Math.min(600, session.durationMin))
    : 0;
  if (mins <= 0) return 0;
  const meta = CROSS_TRAINING_SPORT_META[session.sport];
  if (!meta) return 0;
  const kg =
    weightKg && Number.isFinite(weightKg) && weightKg >= 35 && weightKg <= 220
      ? weightKg
      : DEFAULT_WEIGHT_KG;
  const met = meta.mets[EFFORT_INDEX[session.effort]];
  return Math.round(((met * 3.5 * kg) / 200) * mins);
}

export function summarizeCrossTrainingRange(
  sessions: readonly CrossTrainingSession[],
  startDateKey: string,
  endDateKey: string,
  weightKg?: number | null
): CrossTrainingWeekSummary {
  let sessionCount = 0;
  let totalMinutes = 0;
  let totalLoadAU = 0;
  let totalCalories = 0;

  for (const s of sessions) {
    if (s.date < startDateKey || s.date > endDateKey) continue;
    sessionCount += 1;
    totalMinutes += s.durationMin;
    totalLoadAU += crossTrainingLoadAU(s);
    totalCalories += estimateCrossTrainingCalories(s, weightKg);
  }

  return {
    sessionCount,
    totalMinutes: Math.round(totalMinutes),
    totalLoadAU: Math.round(totalLoadAU * 10) / 10,
    runEquivMinutes: Math.round(totalLoadAU),
    totalCalories,
  };
}

export function readCrossTrainingSessions(
  uid: string | null | undefined
): CrossTrainingSession[] {
  const raw = readString(crossTrainingStorageKey(uid));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is CrossTrainingSession =>
          Boolean(entry) &&
          typeof entry === "object" &&
          typeof (entry as CrossTrainingSession).id === "string" &&
          typeof (entry as CrossTrainingSession).date === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test((entry as CrossTrainingSession).date) &&
          isSport((entry as CrossTrainingSession).sport) &&
          typeof (entry as CrossTrainingSession).durationMin === "number" &&
          Number.isFinite((entry as CrossTrainingSession).durationMin) &&
          (entry as CrossTrainingSession).durationMin > 0 &&
          isEffort((entry as CrossTrainingSession).effort)
      )
      .slice(0, MAX_SESSIONS)
      .map((entry) => ({
        id: entry.id,
        date: entry.date,
        sport: entry.sport,
        durationMin: Math.round(Math.min(600, entry.durationMin)),
        effort: entry.effort,
        ...(typeof entry.distanceM === "number" &&
        Number.isFinite(entry.distanceM) &&
        entry.distanceM > 0
          ? { distanceM: Math.round(entry.distanceM) }
          : {}),
        ...(typeof entry.avgHr === "number" &&
        Number.isFinite(entry.avgHr) &&
        entry.avgHr >= 40 &&
        entry.avgHr <= 230
          ? { avgHr: Math.round(entry.avgHr) }
          : {}),
        ...(typeof entry.note === "string" && entry.note.trim()
          ? { note: entry.note.trim().slice(0, MAX_NOTE_LEN) }
          : {}),
        createdAtMs:
          typeof entry.createdAtMs === "number" &&
          Number.isFinite(entry.createdAtMs)
            ? entry.createdAtMs
            : 0,
      }))
      .sort((a, b) =>
        b.date !== a.date
          ? b.date.localeCompare(a.date)
          : b.createdAtMs - a.createdAtMs
      );
  } catch {
    return [];
  }
}

const cacheByUid = new Map<string, CrossTrainingSession[]>();
const listeners = new Set<() => void>();

function notifyAll(): void {
  listeners.forEach((fn) => fn());
}

function loadList(uid: string | null | undefined): CrossTrainingSession[] {
  const uidKey = uid || "anon";
  const cached = cacheByUid.get(uidKey);
  if (cached) return cached;
  const list = readCrossTrainingSessions(uidKey);
  cacheByUid.set(uidKey, list);
  return list;
}

function saveList(
  uid: string | null | undefined,
  next: CrossTrainingSession[]
): CrossTrainingSession[] {
  const uidKey = uid || "anon";
  const sorted = [...next]
    .sort((a, b) =>
      b.date !== a.date
        ? b.date.localeCompare(a.date)
        : b.createdAtMs - a.createdAtMs
    )
    .slice(0, MAX_SESSIONS);
  writeString(crossTrainingStorageKey(uidKey), JSON.stringify(sorted));
  cacheByUid.set(uidKey, sorted);
  notifyAll();
  return sorted;
}

export function addCrossTrainingSession(
  uid: string | null | undefined,
  input: CrossTrainingInput
): CrossTrainingSession | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return null;
  if (!isSport(input.sport) || !isEffort(input.effort)) return null;
  const durationMin = Math.round(input.durationMin);
  if (!Number.isFinite(durationMin) || durationMin < 1 || durationMin > 600) {
    return null;
  }

  const now = Date.now();
  const cleanNote = input.note?.trim().slice(0, MAX_NOTE_LEN);
  const created: CrossTrainingSession = {
    id: `xt-${input.sport}-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    date: input.date,
    sport: input.sport,
    durationMin,
    effort: input.effort,
    ...(input.distanceM &&
    Number.isFinite(input.distanceM) &&
    input.distanceM > 0
      ? { distanceM: Math.round(input.distanceM) }
      : {}),
    ...(input.avgHr &&
    Number.isFinite(input.avgHr) &&
    input.avgHr >= 40 &&
    input.avgHr <= 230
      ? { avgHr: Math.round(input.avgHr) }
      : {}),
    ...(cleanNote ? { note: cleanNote } : {}),
    createdAtMs: now,
  };

  saveList(uid, [created, ...loadList(uid)]);
  return created;
}

export function deleteCrossTrainingSession(
  uid: string | null | undefined,
  id: string
): void {
  const current = loadList(uid);
  if (!current.some((s) => s.id === id)) return;
  saveList(
    uid,
    current.filter((s) => s.id !== id)
  );
}

export function resetCrossTrainingCache(): void {
  cacheByUid.clear();
}

export function useCrossTrainingSessions(uid: string | null | undefined) {
  const uidKey = uid || "anon";
  const subscribe = useCallback((listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  const getSnapshot = useCallback(() => loadList(uidKey), [uidKey]);
  const sessions = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const add = useCallback(
    (input: CrossTrainingInput) => addCrossTrainingSession(uidKey, input),
    [uidKey]
  );
  const remove = useCallback(
    (id: string) => deleteCrossTrainingSession(uidKey, id),
    [uidKey]
  );

  return { sessions, add, remove };
}
