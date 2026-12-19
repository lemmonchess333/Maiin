/**
 * Runs from Apple Health on the web (Run31): a sample, so the question and
 * Home's line can be seen in the preview. Apple Health is read only in the
 * iPhone app; here three made-up workouts stand in for it, nothing is read
 * from an account and nothing is saved to one.
 *
 * Under automation the sample never shows (as the first-visit guide never
 * does), so no spec or capture meets it unless it asks: a capture spec
 * sets `tropos-health-runs-sample` to "on".
 */
import type { HealthRunningWorkout } from "./healthKit";
import type { HealthRunSource } from "./healthRunStore";
import { isAutomated } from "./launchSplash";
import { readString, scopedKey, writeString } from "./localStore";

/** Set to "on" in localStorage, a capture spec shows the sample under
 *  automation. Device state: it is planted before the account exists. */
export const HEALTH_RUNS_SAMPLE_KEY = "tropos-health-runs-sample";

export function sampleAllowed(
  nav: Pick<Navigator, "webdriver"> | undefined,
  automationFlag: string | null
): boolean {
  return !isAutomated(nav) || automationFlag === "on";
}

/** `sampleAllowed` for this browser. */
export function sampleAllowedHere(): boolean {
  return sampleAllowed(
    typeof navigator === "undefined" ? undefined : navigator,
    readString(HEALTH_RUNS_SAMPLE_KEY)
  );
}

const seenKey = (uid: string) =>
  scopedKey("tropos:health-runs-sample-seen:v1", uid);

/** This account has been through the sample on this browser, or closed
 *  it: Home does not offer it again. */
export function sampleSeenHere(uid: string): boolean {
  return readString(seenKey(uid)) === "1";
}

export function markSampleSeen(uid: string) {
  writeString(seenKey(uid), "1");
}

const DAY_MS = 86_400_000;
const WATCH = "com.apple.health.5A3D1C1E-0000-4000-8000-0000000000AA";

/** Three runs in the last ten days: two the watch recorded, one typed
 *  into the Health app, so the note about what counts where shows. */
export function sampleWorkouts(now: number): HealthRunningWorkout[] {
  const run = (
    n: number,
    daysAgo: number,
    metres: number,
    seconds: number,
    over: Partial<HealthRunningWorkout> = {}
  ): HealthRunningWorkout => {
    const day = new Date(now - daysAgo * DAY_MS);
    day.setHours(7, 10, 0, 0);
    return {
      platformId: `5a3d1c1e-0000-4000-8000-00000000000${n}`,
      startDate: day.toISOString(),
      endDate: new Date(day.getTime() + (seconds + 45) * 1000).toISOString(),
      duration: seconds,
      totalDistance: metres,
      sourceName: "Apple Watch",
      sourceId: WATCH,
      ...over,
    };
  };
  return [
    run(1, 9, 3100, 1025, {
      sourceName: "Health",
      sourceId: "com.apple.Health",
      metadata: { HKWasUserEntered: "1" },
    }),
    run(2, 5, 8200, 2670),
    run(3, 2, 5000, 1570),
  ];
}

/** The sample as a source: always there, always allowed, never fails. */
export function sampleHealthSource(): HealthRunSource {
  return {
    available: async () => true,
    ask: async () => "granted",
    read: async (_start, end) => sampleWorkouts(end.getTime()),
  };
}
