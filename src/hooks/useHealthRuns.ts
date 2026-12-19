import { useLayoutEffect, useSyncExternalStore } from "react";
import { useUid } from "@/lib/auth";
import {
  healthRunsState,
  NO_HEALTH_RUNS,
  primeHealthRuns,
  subscribeHealthRuns,
  type HealthRunsState,
} from "@/lib/healthRunFlow";

/**
 * Where the signed-in person is with runs from Apple Health (Run31): the
 * one state Home's line and Settings both draw (`healthRunFlow.ts`).
 * Another account's state, or none, reads as nothing.
 *
 * What the phone already knows is applied here, in a layout effect, so
 * the first screen that draws the line has it before the browser paints:
 * Home shows its row as it opens, never a moment after. It lives in the
 * screens that draw it, not the app's first load.
 */
export function useHealthRuns(): HealthRunsState {
  const uid = useUid();
  useLayoutEffect(() => {
    if (uid) primeHealthRuns(uid);
  }, [uid]);
  const state = useSyncExternalStore(subscribeHealthRuns, healthRunsState);
  return uid && state.uid === uid ? state : NO_HEALTH_RUNS;
}

/**
 * The steps that read Health and save runs, loaded when first needed:
 * they pull in how a run is built and saved, which Home's first load has
 * no use for.
 */
export function loadHealthRunSteps() {
  return import("@/lib/healthRunSteps");
}
