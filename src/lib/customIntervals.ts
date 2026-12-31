/**
 * Structured interval presets & user-saved custom interval workouts
 * (Garmin Connect / COROS / WorkOutDoors / Runna pattern).
 *
 * Unlocks time-based (`workDuration`) AND distance-based (`workDistance`)
 * interval building, warm-up/cool-down blocks, unit-aware pace entry, and
 * 1-tap reusable custom workouts — all producing the exact `RunConfig.intervals`
 * shape consumed by `segmentsFromIntervals` and `Run.tsx`.
 *
 * The saved ones are kept in the account
 * (`users/{uid}/customIntervals/{id}`, `accountList.ts`).
 */
import { useCallback } from "react";
import {
  collection,
  orderBy,
  query,
  type DocumentData,
} from "firebase/firestore";
import { accountList, useAccountList } from "@/lib/accountList";
import { db } from "@/lib/firebase";
import { KM_PER_MILE, type DistanceUnit } from "@/lib/distanceUnits";
import type { PaceTable } from "@/lib/runPaces";

export interface IntervalSpec {
  reps: number;
  workDistance?: number;
  workDuration?: number;
  workPace?: number;
  restDuration: number;
  warmupDuration?: number;
  cooldownDuration?: number;
}

export interface IntervalPreset {
  id: string;
  name: string;
  summary: string;
  /** Which personalized pace zone scales this preset when no explicit workPace is stored. */
  paceZone?: "intervals" | "threshold";
  spec: IntervalSpec;
  builtIn?: boolean;
}

export interface SavedInterval extends IntervalPreset {
  createdAtMs: number;
}

export const BUILT_IN_INTERVAL_PRESETS: readonly IntervalPreset[] = [
  {
    id: "preset-8x400",
    name: "8 × 400 m track",
    summary: "10 min warm-up · 8 × 400 m · 90 s jog",
    paceZone: "intervals",
    builtIn: true,
    spec: {
      reps: 8,
      workDistance: 400,
      restDuration: 90,
      warmupDuration: 600,
      cooldownDuration: 300,
    },
  },
  {
    id: "preset-5x1k",
    name: "5 × 1K VO2",
    summary: "10 min warm-up · 5 × 1K · 2 min jog",
    paceZone: "intervals",
    builtIn: true,
    spec: {
      reps: 5,
      workDistance: 1000,
      restDuration: 120,
      warmupDuration: 600,
      cooldownDuration: 300,
    },
  },
  {
    id: "preset-6x3min",
    name: "6 × 3 min VO2",
    summary: "10 min warm-up · 6 × 3 min · 2 min easy",
    paceZone: "intervals",
    builtIn: true,
    spec: {
      reps: 6,
      workDuration: 180,
      restDuration: 120,
      warmupDuration: 600,
      cooldownDuration: 300,
    },
  },
  {
    id: "preset-10x1min",
    name: "10 × 1 min fartlek",
    summary: "10 min warm-up · 10 × 1 min · 1 min float",
    paceZone: "intervals",
    builtIn: true,
    spec: {
      reps: 10,
      workDuration: 60,
      restDuration: 60,
      warmupDuration: 600,
      cooldownDuration: 300,
    },
  },
  {
    id: "preset-4x8min",
    name: "4 × 8 min cruise",
    summary: "10 min warm-up · 4 × 8 min threshold · 90 s easy",
    paceZone: "threshold",
    builtIn: true,
    spec: {
      reps: 4,
      workDuration: 480,
      restDuration: 90,
      warmupDuration: 600,
      cooldownDuration: 300,
    },
  },
];

/** Scale a built-in preset with the runner's personalized pace zone when available. */
export function resolvePresetSpec(
  preset: IntervalPreset,
  paceTable?: Pick<PaceTable, "interval" | "threshold"> | null
): IntervalSpec {
  if (preset.spec.workPace && preset.spec.workPace > 0) {
    return { ...preset.spec };
  }
  const band =
    preset.paceZone === "threshold"
      ? paceTable?.threshold
      : preset.paceZone === "intervals"
        ? paceTable?.interval
        : undefined;
  const zonePace =
    band && band[0] > 0 && band[1] > 0
      ? Math.round((band[0] + band[1]) / 2)
      : undefined;
  return {
    ...preset.spec,
    ...(zonePace && zonePace > 0 ? { workPace: zonePace } : {}),
  };
}

/** Parse a "M:SS" pace typed in the user's display unit into canonical s/km. */
export function parsePaceInputToSecPerKm(
  raw: string,
  unit: DistanceUnit
): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const match = trimmed.match(/^(\d{1,2}):([0-5]\d)$/);
  if (!match) return undefined;
  const secInDisplayUnit = Number(match[1]) * 60 + Number(match[2]);
  if (secInDisplayUnit < 120 || secInDisplayUnit > 1200) return undefined;
  return unit === "mi"
    ? Math.round(secInDisplayUnit / KM_PER_MILE)
    : secInDisplayUnit;
}

/** Format canonical s/km as "M:SS" in the user's display unit for an input value. */
export function formatPaceInput(
  secPerKm: number | undefined,
  unit: DistanceUnit
): string {
  if (!secPerKm || !Number.isFinite(secPerKm) || secPerKm <= 0) return "";
  const total = Math.round(unit === "mi" ? secPerKm * KM_PER_MILE : secPerKm);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function describeIntervalSpec(spec: IntervalSpec): string {
  const work = spec.workDuration
    ? `${Math.max(1, Math.round(spec.workDuration / 60))} min`
    : spec.workDistance && spec.workDistance >= 1000
      ? `${(spec.workDistance / 1000).toFixed(spec.workDistance % 1000 === 0 ? 0 : 1)}K`
      : `${spec.workDistance ?? 400} m`;
  const rest =
    spec.restDuration >= 60 && spec.restDuration % 60 === 0
      ? `${spec.restDuration / 60} min`
      : `${spec.restDuration} s`;
  return `${spec.reps} × ${work} · ${rest} rest`;
}

/** One more is refused. Two phones that each kept their own can come to more
 *  between them, and every one of those is kept. */
const MAX_SAVED_INTERVALS = 20;
const MAX_NAME_LEN = 48;
/** Ten hours, 100 km and an hour a km: past any of them is a slip. */
const MAX_SECONDS = 36_000;
const MAX_METRES = 100_000;
const MAX_PACE = 3_600;

const between = (low: number, value: number, high: number) =>
  Math.max(low, Math.min(high, Math.round(value)));
const positive = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v > 0;

/** The workout as it is stored, each figure within what the rules take. */
function storedSpec(spec: Partial<IntervalSpec>): IntervalSpec {
  return {
    reps: between(1, spec.reps ?? 1, 30),
    ...(positive(spec.workDuration)
      ? { workDuration: between(1, spec.workDuration, MAX_SECONDS) }
      : {
          workDistance: between(
            100,
            positive(spec.workDistance) ? spec.workDistance : 400,
            MAX_METRES
          ),
        }),
    ...(positive(spec.workPace)
      ? { workPace: between(1, spec.workPace, MAX_PACE) }
      : {}),
    restDuration: between(
      10,
      typeof spec.restDuration === "number" &&
        Number.isFinite(spec.restDuration)
        ? spec.restDuration
        : 90,
      600
    ),
    ...(positive(spec.warmupDuration)
      ? { warmupDuration: between(1, spec.warmupDuration, MAX_SECONDS) }
      : {}),
    ...(positive(spec.cooldownDuration)
      ? { cooldownDuration: between(1, spec.cooldownDuration, MAX_SECONDS) }
      : {}),
  };
}

/** A saved workout from its document, or null when it cannot be used. */
export function parseSavedInterval(
  id: string,
  data: DocumentData
): SavedInterval | null {
  const { name, spec } = data;
  if (typeof name !== "string" || !name.trim()) return null;
  if (!spec || typeof spec !== "object" || !positive(spec.reps)) return null;
  const kept = storedSpec(spec);
  // One kept on a phone before the account had them says when only in its id.
  const madeAt = positive(data.createdAtMs)
    ? data.createdAtMs
    : parseInt(id.split("-")[1] ?? "", 36);
  return {
    id,
    name: name.trim().slice(0, MAX_NAME_LEN),
    summary: describeIntervalSpec(kept),
    spec: kept,
    createdAtMs: Number.isSafeInteger(madeAt) ? madeAt : 0,
  };
}

export const customIntervalList = accountList<SavedInterval>({
  name: "customIntervals",
  folder: (uid) => collection(db, "users", uid, "customIntervals"),
  newest: (folder) => query(folder, orderBy("createdAtMs", "desc")),
  parse: parseSavedInterval,
  fields: ({ name, spec, createdAtMs }) => ({ name, spec, createdAtMs }),
  newestFirst: (a, b) =>
    b.createdAtMs - a.createdAtMs || a.id.localeCompare(b.id),
  phoneKey: "tropos.running.customIntervals",
});

export const readCustomIntervals = customIntervalList.read;

/** Null when it has no name, a name already taken, or no room. */
export function saveCustomInterval(
  uid: string,
  name: string,
  spec: IntervalSpec
): SavedInterval | null {
  const cleanName = name.trim().slice(0, MAX_NAME_LEN);
  if (!cleanName || spec.reps < 1) return null;
  const current = readCustomIntervals(uid);
  if (
    current.some((p) => p.name.toLowerCase() === cleanName.toLowerCase()) ||
    current.length >= MAX_SAVED_INTERVALS
  ) {
    return null;
  }

  const now = Date.now();
  const kept = storedSpec(spec);
  const created: SavedInterval = {
    id: `iv-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    summary: describeIntervalSpec(kept),
    spec: kept,
    createdAtMs: now,
  };
  return customIntervalList.put(uid, created) ? created : null;
}

export function deleteCustomInterval(uid: string, id: string): void {
  customIntervalList.remove(uid, id);
}

export function useCustomIntervals(uid: string | null | undefined) {
  const saved = useAccountList(customIntervalList, uid);

  const save = useCallback(
    (name: string, spec: IntervalSpec) =>
      uid ? saveCustomInterval(uid, name, spec) : null,
    [uid]
  );
  const remove = useCallback(
    (id: string) => {
      if (uid) deleteCustomInterval(uid, id);
    },
    [uid]
  );

  return { saved, save, remove };
}
