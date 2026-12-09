/**
 * Structured interval presets & user-saved custom interval workouts
 * (Garmin Connect / COROS / WorkOutDoors / Runna pattern).
 *
 * Unlocks time-based (`workDuration`) AND distance-based (`workDistance`)
 * interval building, warm-up/cool-down blocks, unit-aware pace entry, and
 * 1-tap reusable custom workouts — all producing the exact `RunConfig.intervals`
 * shape consumed by `segmentsFromIntervals` and `Run.tsx`.
 */
import { useCallback, useSyncExternalStore } from "react";
import { readString, writeString } from "@/lib/localStore";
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

const STORAGE_KEY_BASE = "tropos.running.customIntervals";
const MAX_SAVED_INTERVALS = 20;
const MAX_NAME_LEN = 48;

export function customIntervalsStorageKey(
  uid: string | null | undefined
): string {
  return `${uid || "anon"}:${STORAGE_KEY_BASE}`;
}

export function readCustomIntervals(
  uid: string | null | undefined
): IntervalPreset[] {
  const raw = readString(customIntervalsStorageKey(uid));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is IntervalPreset =>
          Boolean(entry) &&
          typeof entry === "object" &&
          typeof (entry as IntervalPreset).id === "string" &&
          typeof (entry as IntervalPreset).name === "string" &&
          (entry as IntervalPreset).name.trim().length > 0 &&
          Boolean((entry as IntervalPreset).spec) &&
          typeof (entry as IntervalPreset).spec.reps === "number" &&
          (entry as IntervalPreset).spec.reps >= 1
      )
      .slice(0, MAX_SAVED_INTERVALS)
      .map((entry) => ({
        id: entry.id,
        name: entry.name.trim().slice(0, MAX_NAME_LEN),
        summary: describeIntervalSpec(entry.spec),
        spec: {
          reps: Math.max(1, Math.min(30, Math.round(entry.spec.reps))),
          ...(entry.spec.workDuration && entry.spec.workDuration > 0
            ? { workDuration: Math.round(entry.spec.workDuration) }
            : {
                workDistance: Math.max(
                  100,
                  Math.round(entry.spec.workDistance ?? 400)
                ),
              }),
          ...(entry.spec.workPace && entry.spec.workPace > 0
            ? { workPace: Math.round(entry.spec.workPace) }
            : {}),
          restDuration: Math.max(
            10,
            Math.min(600, Math.round(entry.spec.restDuration ?? 90))
          ),
          ...(entry.spec.warmupDuration && entry.spec.warmupDuration > 0
            ? { warmupDuration: Math.round(entry.spec.warmupDuration) }
            : {}),
          ...(entry.spec.cooldownDuration && entry.spec.cooldownDuration > 0
            ? { cooldownDuration: Math.round(entry.spec.cooldownDuration) }
            : {}),
        },
      }));
  } catch {
    return [];
  }
}

const cacheByUid = new Map<string, IntervalPreset[]>();
const listeners = new Set<() => void>();

function notifyAll(): void {
  listeners.forEach((fn) => fn());
}

function loadList(uid: string | null | undefined): IntervalPreset[] {
  const uidKey = uid || "anon";
  const cached = cacheByUid.get(uidKey);
  if (cached) return cached;
  const list = readCustomIntervals(uidKey);
  cacheByUid.set(uidKey, list);
  return list;
}

function saveList(
  uid: string | null | undefined,
  next: IntervalPreset[]
): IntervalPreset[] {
  const uidKey = uid || "anon";
  const bounded = next.slice(0, MAX_SAVED_INTERVALS);
  writeString(customIntervalsStorageKey(uidKey), JSON.stringify(bounded));
  cacheByUid.set(uidKey, bounded);
  notifyAll();
  return bounded;
}

export function saveCustomInterval(
  uid: string | null | undefined,
  name: string,
  spec: IntervalSpec
): IntervalPreset | null {
  const cleanName = name.trim().slice(0, MAX_NAME_LEN);
  if (!cleanName || spec.reps < 1) return null;
  const current = loadList(uid);
  if (
    current.some((p) => p.name.toLowerCase() === cleanName.toLowerCase()) ||
    current.length >= MAX_SAVED_INTERVALS
  ) {
    return null;
  }

  const normalized: IntervalSpec = {
    reps: Math.max(1, Math.min(30, Math.round(spec.reps))),
    ...(spec.workDuration && spec.workDuration > 0
      ? { workDuration: Math.round(spec.workDuration) }
      : { workDistance: Math.max(100, Math.round(spec.workDistance ?? 400)) }),
    ...(spec.workPace && spec.workPace > 0
      ? { workPace: Math.round(spec.workPace) }
      : {}),
    restDuration: Math.max(10, Math.min(600, Math.round(spec.restDuration))),
    ...(spec.warmupDuration && spec.warmupDuration > 0
      ? { warmupDuration: Math.round(spec.warmupDuration) }
      : {}),
    ...(spec.cooldownDuration && spec.cooldownDuration > 0
      ? { cooldownDuration: Math.round(spec.cooldownDuration) }
      : {}),
  };

  const created: IntervalPreset = {
    id: `iv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    summary: describeIntervalSpec(normalized),
    spec: normalized,
  };
  saveList(uid, [created, ...current]);
  return created;
}

export function deleteCustomInterval(
  uid: string | null | undefined,
  id: string
): void {
  const current = loadList(uid);
  if (!current.some((p) => p.id === id)) return;
  saveList(
    uid,
    current.filter((p) => p.id !== id)
  );
}

export function resetCustomIntervalsCache(): void {
  cacheByUid.clear();
}

export function useCustomIntervals(uid: string | null | undefined) {
  const uidKey = uid || "anon";
  const subscribe = useCallback((listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  const getSnapshot = useCallback(() => loadList(uidKey), [uidKey]);
  const saved = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const save = useCallback(
    (name: string, spec: IntervalSpec) => saveCustomInterval(uidKey, name, spec),
    [uidKey]
  );
  const remove = useCallback(
    (id: string) => deleteCustomInterval(uidKey, id),
    [uidKey]
  );

  return { saved, save, remove };
}
