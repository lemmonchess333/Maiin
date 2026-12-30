/**
 * Cross-training aerobic cardio sessions (Strava / Garmin / Runna / COROS pattern).
 *
 * Lets hybrid and recovering runners log non-impact or alternate-modality cardio
 * (Cycling, Swimming, Rowing, Elliptical, SkiErg, Incline Walk / Hike) with
 * Banister/Foster aerobic load credit (AU) that feeds into Tropos's Hybrid
 * Fitness-Fatigue-Form (PMC) model WITHOUT inflating running mileage, pace
 * benchmarks, or shoe wear.
 *
 * Kept in the account (`users/{uid}/crossTraining/{id}`, `accountList.ts`).
 */
import { useCallback } from "react";
import {
  collection,
  limit,
  orderBy,
  query,
  type DocumentData,
} from "firebase/firestore";
import { accountList, useAccountList } from "@/lib/accountList";
import { db } from "@/lib/firebase";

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

/** The newest sessions read, and no more: the list grows for years. The
 *  furthest back a screen looks is `TRAINING_LOAD_DAYS`, 84, so this is two
 *  a day of them. Older ones stay in the account and in the backup. */
const SESSIONS_READ = 180;
const MAX_NOTE_LEN = 140;
/** 2,000 km: past it is a slip. */
const MAX_DISTANCE_M = 2_000_000;
const DEFAULT_WEIGHT_KG = 72;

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

const isNumber = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

/** The optional details worth keeping: a figure outside its range is not. */
function details({
  distanceM,
  avgHr,
  note,
}: {
  distanceM?: unknown;
  avgHr?: unknown;
  note?: unknown;
}): Pick<CrossTrainingSession, "distanceM" | "avgHr" | "note"> {
  const text = typeof note === "string" && note.trim().slice(0, MAX_NOTE_LEN);
  return {
    ...(isNumber(distanceM) && distanceM > 0
      ? {
          distanceM: Math.max(
            1,
            Math.min(MAX_DISTANCE_M, Math.round(distanceM))
          ),
        }
      : {}),
    ...(isNumber(avgHr) && avgHr >= 40 && avgHr <= 230
      ? { avgHr: Math.round(avgHr) }
      : {}),
    ...(text ? { note: text } : {}),
  };
}

/** A session from its document, or null when it cannot be counted. */
export function parseCrossTrainingSession(
  id: string,
  data: DocumentData
): CrossTrainingSession | null {
  const { date, sport, durationMin, effort, createdAtMs } = data;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    return null;
  if (!isSport(sport) || !isEffort(effort)) return null;
  if (!isNumber(durationMin) || durationMin <= 0) return null;
  return {
    id,
    date,
    sport,
    durationMin: Math.max(1, Math.min(600, Math.round(durationMin))),
    effort,
    ...details(data),
    createdAtMs: isNumber(createdAtMs) ? Math.max(0, createdAtMs) : 0,
  };
}

export const crossTrainingList = accountList<CrossTrainingSession>({
  name: "crossTraining",
  folder: (uid) => collection(db, "users", uid, "crossTraining"),
  newest: (folder) =>
    query(folder, orderBy("date", "desc"), limit(SESSIONS_READ)),
  most: SESSIONS_READ,
  parse: parseCrossTrainingSession,
  fields: ({ id: _id, ...fields }) => fields,
  newestFirst: (a, b) =>
    b.date.localeCompare(a.date) ||
    b.createdAtMs - a.createdAtMs ||
    a.id.localeCompare(b.id),
  phoneKey: "tropos.running.crossTraining",
});

export const readCrossTrainingSessions = crossTrainingList.read;

export function addCrossTrainingSession(
  uid: string,
  input: CrossTrainingInput
): CrossTrainingSession | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return null;
  if (!isSport(input.sport) || !isEffort(input.effort)) return null;
  const durationMin = Math.round(input.durationMin);
  if (!Number.isFinite(durationMin) || durationMin < 1 || durationMin > 600) {
    return null;
  }

  const now = Date.now();
  const created: CrossTrainingSession = {
    id: `xt-${input.sport}-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    date: input.date,
    sport: input.sport,
    durationMin,
    effort: input.effort,
    ...details(input),
    createdAtMs: now,
  };
  return crossTrainingList.put(uid, created) ? created : null;
}

export function deleteCrossTrainingSession(uid: string, id: string): void {
  crossTrainingList.remove(uid, id);
}

export function useCrossTrainingSessions(uid: string | null | undefined) {
  const sessions = useAccountList(crossTrainingList, uid);

  const add = useCallback(
    (input: CrossTrainingInput) =>
      uid ? addCrossTrainingSession(uid, input) : null,
    [uid]
  );
  const remove = useCallback(
    (id: string) => {
      if (uid) deleteCrossTrainingSession(uid, id);
    },
    [uid]
  );

  return { sessions, add, remove };
}
