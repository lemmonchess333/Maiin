import type { ActivityType, RunPlace } from "@/types/run";
import { isOutdoorGpsRun, requiresManualDistance } from "./runGuards";

/**
 * Stat eligibility predicates for run records. Five sibling policies
 * — the matrix lives here so the differences are visible side-by-side.
 *
 *  - {@link isVolumeEligible} — does this run count toward total runs,
 *    total distance, weekly km, lifetime totals, streak days? Includes
 *    treadmill + manual.
 *    (A treadmill run is one by its `place`, or, saved before Pgm8, by its
 *    `activityType: "treadmill"`; `isTreadmillRun` in runGuards.ts reads
 *    both, so every policy below treats old and new treadmill runs alike.)
 *  - {@link isSharedEligible} — does this run count in a figure other
 *    people see: a league standing, a challenge, the community goal, a
 *    Space's week, the pulse? Volume's runs, without one added from Apple
 *    Health that no device recorded (Run31).
 *  - {@link isPaceEligible} — does this run count toward Best Pace,
 *    the best-pace and Longest Run records, outdoor-style PRs?
 *    Outdoor GPS only. Strict policy.
 *  - {@link isIndoorPaceEligible} — does this run count toward the PRs
 *    tab's Indoor records? Treadmill + manual only, on the strict
 *    policy's floors: a typed distance sets an indoor record, never an
 *    outdoor one.
 *  - {@link isPaceTrendEligible} — does this run count toward the pace
 *    trend badge ("PR" / "Faster" / "Steady") on RunSummary? Outdoor
 *    GPS only, but lenient on legacy docs missing `activityType`.
 *
 * Policy divergence (intentional, do not unify):
 *
 *   ┌────────────────────────┬───────────────────┬────────────────────────┐
 *   │ dimension              │ isPaceEligible    │ isPaceTrendEligible    │
 *   ├────────────────────────┼───────────────────┼────────────────────────┤
 *   │ distance floor         │ ≥ 50m             │ > 0m                   │
 *   │ duration floor         │ ≥ 30s             │ none (no input field)  │
 *   │ undefined activityType │ INELIGIBLE        │ ELIGIBLE (legacy)      │
 *   │ avgPace                │ Number.isFinite>0 │ > 0                    │
 *   └────────────────────────┴───────────────────┴────────────────────────┘
 *
 * The strict policy guards records that ENTER the user's outdoor PR
 * leaderboard — a treadmill 2km / 5:17 record can't masquerade as a
 * the best-pace records. The lenient policy guards the trend BADGE, where
 * pre-Sprint-1 docs (missing `activityType`) must remain visible or
 * historical trend data evaporates.
 *
 * All helpers are pure and read off Firestore data payloads; defaults
 * treat missing `isInvalid` / `savedAnyway` fields as not-flagged so
 * legacy docs stay counted on their respective policies.
 */

export interface RunRecord {
  isInvalid?: boolean;
  savedAnyway?: boolean;
  distance?: number; // metres
  duration?: number; // seconds
  avgPace?: number; // sec/km
  activityType?: ActivityType | string;
  /** Where the run happened: "treadmill" (Pgm8), else absent or null. */
  place?: RunPlace | string | null;
  /** Local "yyyy-MM-dd". Absent on older run documents, which is why every
   *  consumer of it must tolerate the field being missing. */
  date?: string;
  id?: string;
  /** On a run added from Apple Health (Run31), what the app stored about
   *  the Health workout. `unknown` because {@link isSharedEligible} is the
   *  reader that checks its shape. */
  healthImport?: unknown;
}

/** Narrower input for {@link isPaceTrendEligible} — caller-side shapes
 *  (e.g. `RunForTrend` in paceTrends.ts) carry `distance` and
 *  `avgPace` as required fields because the surrounding logic can't
 *  meaningfully run without them. Kept distinct from `RunRecord`
 *  rather than coercing one shape into the other. */
export interface RunPaceTrendInput {
  isInvalid?: boolean;
  savedAnyway?: boolean;
  distance: number; // metres
  avgPace: number; // sec/km
  activityType?: ActivityType | string;
  /** Where the run happened: "treadmill" (Pgm8), else absent or null. */
  place?: RunPlace | string | null;
}

/** Base eligibility floor — also the building block for pace
 *  eligibility. Mirrors the validity contract in
 *  `getInvalidRunReason()` (runGuards.ts) but reads off the
 *  persisted document rather than live values. */
export function isVolumeEligible(run: RunRecord): boolean {
  if (run.isInvalid === true) return false;
  if (run.savedAnyway === true) return false;
  const distance = run.distance ?? 0;
  const duration = run.duration ?? 0;
  return distance >= 50 && duration >= 30;
}

/** Does this run count in a figure other people see (Run31 call 3)?
 *  Every run that counts for its owner does, except a run added from
 *  Apple Health that no device recorded: `healthImport.recordedByDevice`
 *  is true only when HealthKit's own record says a watch or a phone
 *  recorded the workout. A run typed into Health by hand, and one whose
 *  source cannot be told, stays the person's own record. The server
 *  decides every such figure (`isSharedEligibleRun` in
 *  functions/lib/runEligibility.js, pinned to this copy by
 *  runEligibility.cross.test.ts); the app reads this to say so on the
 *  run's page. */
export function isSharedEligible(run: RunRecord): boolean {
  if (!isVolumeEligible(run)) return false;
  const added = run.healthImport;
  if (added === undefined || added === null) return true;
  return (
    typeof added === "object" &&
    (added as { recordedByDevice?: unknown }).recordedByDevice === true
  );
}

/** Pace / outdoor-PR eligibility (STRICT). Layered on top of volume
 *  and further constrained to outdoor GPS sources with a positive,
 *  finite avgPace. Treadmill and manual flow through volume but
 *  not here. Unknown / missing activityType is treated
 *  conservatively as ineligible — a legacy doc that doesn't
 *  declare its source shouldn't get to set a Best Pace. */
export function isPaceEligible(run: RunRecord): boolean {
  if (!isVolumeEligible(run)) return false;
  if (!run.activityType) return false;
  if (!isOutdoorGpsRun(run)) return false;
  const pace = run.avgPace ?? 0;
  return Number.isFinite(pace) && pace > 0;
}

/** Indoor-record eligibility: the strict policy for a treadmill or
 *  manual run, whose distance the runner typed. Volume's floors (so an
 *  invalid or saved-anyway run sets nothing) and a positive, finite
 *  avgPace. Its records are kept apart from the outdoor ones, because a
 *  typed distance is not a measured one. */
export function isIndoorPaceEligible(run: RunRecord): boolean {
  if (!isVolumeEligible(run)) return false;
  if (!requiresManualDistance(run)) return false;
  const pace = run.avgPace ?? 0;
  return Number.isFinite(pace) && pace > 0;
}

/** Pace trend badge eligibility (LENIENT). Used by the RunSummary
 *  pace-trend chip ("PR" / "Faster" / "Steady"). Distinct from
 *  {@link isPaceEligible} along three dimensions documented in the
 *  policy table at the top of this file.
 *
 *  Missing `activityType` is treated as outdoor for legacy compat —
 *  pre-Sprint-1 docs don't carry the field and excluding them
 *  blanketly would erase historical trend data. */
export function isPaceTrendEligible(run: RunPaceTrendInput): boolean {
  if (run.isInvalid === true) return false;
  if (run.savedAnyway === true) return false;
  if (run.avgPace <= 0 || run.distance <= 0) return false;
  // A run with neither a type nor a place reads as outdoor (legacy).
  return isOutdoorGpsRun(run);
}

/** Lifetime run totals — count and metres, eligible runs only. */
export interface LifetimeRunTotals {
  runCount: number;
  totalDistanceM: number;
  /**
   * The earliest eligible run, for the History chronology's "first run".
   *
   * Derived HERE rather than at the surface because this reducer already
   * walks the whole collection — History's own `runs` are scoped to the
   * selected time range, so taking the earliest from those would report
   * whichever run happens to open the current window as the user's first,
   * and the answer would change every time they moved the range.
   *
   * Null when no run passes the eligibility filter.
   */
  firstRun: { id: string; date: string; distanceMetres: number } | null;
}

/**
 * Sum a user's whole `runs` collection into lifetime totals.
 *
 * Consolidated because the rule was hand-written twice and drifted.
 * `useLifetimeRunStats` (History's "Lifetime totals" footer) gated on
 * {@link isVolumeEligible}; the own-profile totals on `UserProfile` did not,
 * under a comment claiming to mirror it. So the SAME user's km and session
 * count differed between the two screens, and the profile was the inflated
 * one: a saved-anyway "too fast" 20 km / 0:08 misclick — the exact case
 * `isVolumeEligible` exists to reject, and which `useHomeData` cites by name
 * for the day's calorie tile — added 20 km to the profile and 0 to History.
 *
 * Both callers now share this. Anything that shows a lifetime run total
 * should too, rather than re-deriving the loop.
 */
export function sumLifetimeRunTotals(
  runs: Iterable<RunRecord>
): LifetimeRunTotals {
  let runCount = 0;
  let totalDistanceM = 0;
  let firstRun: LifetimeRunTotals["firstRun"] = null;
  for (const run of runs) {
    if (!isVolumeEligible(run)) continue;
    runCount += 1;
    totalDistanceM += run.distance ?? 0;
    // A run with no date cannot be placed in a chronology; it still counts
    // towards the totals, which need no date to be correct.
    if (run.date && (!firstRun || run.date < firstRun.date)) {
      firstRun = {
        id: run.id ?? run.date,
        date: run.date,
        distanceMetres: run.distance ?? 0,
      };
    }
  }
  return { runCount, totalDistanceM, firstRun };
}
