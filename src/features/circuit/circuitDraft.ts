import { readJson, remove, writeJson } from "@/lib/localStore";
import type { SessionPlayerCheckpoint } from "@/lib/sessionPlayerCheckpoint";
import type { Circuit, CircuitEffort } from "./circuitTypes";

/**
 * Account-scoped in-progress circuit draft persisted in localStorage so an
 * app switch, phone call, or WebView reload mid-circuit (or on the unsaved
 * finish screen) restores cleanly instead of dropping back to the picker.
 */

const MAX_AGE_MS = 12 * 60 * 60 * 1000;

function circuitDraftKey(uid: string): string {
  return `tropos.circuit.draft:${uid}`;
}

export interface CircuitDraft {
  circuit: Circuit;
  phase: "paused" | "finish";
  finished: boolean;
  effort?: CircuitEffort;
  elapsedSeconds: number;
  startedAt: number;
  completionId: string;
  checkpoint: SessionPlayerCheckpoint | null;
  savedAt: number;
}

export function loadCircuitDraft(
  uid: string | null | undefined,
  now: number = Date.now()
): CircuitDraft | null {
  if (!uid) return null;
  const raw = readJson<Partial<CircuitDraft> | null>(
    circuitDraftKey(uid),
    null
  );
  if (!raw || typeof raw !== "object") return null;
  if (
    !raw.circuit ||
    typeof raw.circuit.id !== "string" ||
    typeof raw.savedAt !== "number" ||
    now - raw.savedAt > MAX_AGE_MS ||
    now - raw.savedAt < -60_000
  ) {
    remove(circuitDraftKey(uid));
    return null;
  }
  if (raw.phase !== "paused" && raw.phase !== "finish") {
    remove(circuitDraftKey(uid));
    return null;
  }
  if (
    typeof raw.elapsedSeconds !== "number" ||
    !Number.isFinite(raw.elapsedSeconds) ||
    raw.elapsedSeconds < 0 ||
    typeof raw.startedAt !== "number" ||
    typeof raw.completionId !== "string"
  ) {
    remove(circuitDraftKey(uid));
    return null;
  }
  return {
    circuit: raw.circuit,
    phase: raw.phase,
    finished: Boolean(raw.finished),
    ...(raw.effort ? { effort: raw.effort } : {}),
    elapsedSeconds: raw.elapsedSeconds,
    startedAt: raw.startedAt,
    completionId: raw.completionId,
    checkpoint: raw.checkpoint ?? null,
    savedAt: raw.savedAt,
  };
}

export function saveCircuitDraft(
  uid: string | null | undefined,
  draft: Omit<CircuitDraft, "savedAt">
): boolean {
  if (!uid) return false;
  return writeJson(circuitDraftKey(uid), {
    ...draft,
    savedAt: Date.now(),
  });
}

export function clearCircuitDraft(uid: string | null | undefined): void {
  if (!uid) return;
  remove(circuitDraftKey(uid));
}
