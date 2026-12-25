/**
 * PR-J — soft-link reframe helper. THE source, not a port.
 *
 * This header used to point at `functions/lib/scheduledRunCompletion.js`
 * as "the CommonJS source of truth" and at a cross-test pinning the two
 * equal. Both were DELETED in #1733: the JS "source" was required by
 * nothing (ADR-0008's motivating case — two suites, a parity pin, zero
 * protection on running code), and the server deliberately answers a
 * DIFFERENT question via `functions/lib/raceDayCompletion.js` (a
 * date-scoped ANY over raw docs, vs this file's claim-map over
 * normalised rows — see that file's non-mirror rationale). This TS file
 * is the only implementation of the client rule and carries its own
 * contract now; there is no second copy to keep in step.
 */

import type {
  ScheduledRunDay,
  ManualCompletion,
} from "@/features/program/programTypes";
import { isTreadmillRun } from "@/lib/runGuards";

const GENERAL_DISTANCE_RATIO = 0.7;

/**
 * Q1 P4: a race is run at 95% of its distance, the share the server records
 * it at (`raceDayCompletion.js`'s `RACE_STRICT_DISTANCE_RATIO`, pinned by
 * `raceDayRatio.cross.test.ts`). The app ticked race day at the general
 * 70%, so a race measured at 70 to 95% (a phone that died at 40 km, GPS
 * that read a city short) showed done while the server wrote it down as
 * not run, with no recovery weeks after it (engine audit, 30 November
 * 2026, C4). Race day now has one answer: below 95% the run is an extra,
 * and the race can be logged by hand at its distance (Q1 P4).
 */
export const RACE_DISTANCE_RATIO = 0.95;

const LEGACY_COMPLETED_STATUSES = new Set([
  "completed_exact",
  "completed_modified",
  "completed_late",
]);

export interface ClaimState {
  claimedSavedRunId?: string;
  /** The day the claimed run was run, when it is known: another day's for
   *  a run a day late, a pairing (Eng2 call 2) or a run started from the
   *  planned run's own card ("Done Mon"). */
  claimedRunDate?: string;
  manualCompleted: boolean;
  legacyCompleted: boolean;
}

export interface SavedRunLike {
  id: string;
  date?: string;
  distance?: number;
  avgPace?: number;
  templateId?: string;
  /** The session the run was set up as (`RunConfig.activityType`): what
   *  was run, where `templateId` falls back to what was planned. */
  activityType?: string;
  /** "treadmill" for a run on one (`isTreadmillRun`). */
  place?: string | null;
  createdAt?: { seconds?: number } | Date | number;
  /** The planned run day it was started as (`scheduledRunId`, P0-6): a run
   *  started from a slot's own card fills that slot (Eng2 call 2, C3). */
  scheduledRunId?: string | null;
}

export interface CompletionDeps {
  paceBucketFor: (saved: SavedRunLike) => "quality" | "easy" | string;
  templateQualityBucket: Record<string, "quality" | "easy">;
  plannedDistanceFor?: (runDay: ScheduledRunDay) => number;
  /**
   * Is this template id a RACE? Supplied rather than derived so this
   * module stays template-agnostic (the Q3 P41 reason `templateQualityBucket`
   * is injected too).
   *
   * Race ids are `5k_race` … `marathon_race`, never the literal "race" —
   * comparing against that literal is the trap CLAUDE.md locks and that
   * `raceRunDaysReconcile`, `runHeroState` and `workoutTemplates` each warn
   * about. It is also the bug this predicate replaces.
   */
  isRaceTemplate?: (templateId: string | undefined) => boolean;
  /**
   * Was this saved run itself a quality session (a tempo, intervals or a
   * race)? Pgm7 A5: a hard run is the plan's kind of session, not a pace.
   * Supplied for the same reason as `isRaceTemplate`.
   */
  isQualityRun?: (saved: SavedRunLike) => boolean;
}

function dateKey(dateStr: string | undefined): number | null {
  if (typeof dateStr !== "string" || dateStr.length !== 10) return null;
  const y = parseInt(dateStr.slice(0, 4), 10);
  const m = parseInt(dateStr.slice(5, 7), 10);
  const d = parseInt(dateStr.slice(8, 10), 10);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return null;
  return y * 10000 + m * 100 + d;
}

function shiftDateString(dateStr: string, delta: number): string | null {
  const parts = dateStr.split("-");
  if (parts.length !== 3) return null;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/** The Monday of a "yyyy-MM-dd" day's week, or null when unreadable. */
function mondayOf(dateStr: string | undefined): string | null {
  if (dateKey(dateStr) === null) return null;
  const [y, m, d] = dateStr!.split("-").map((part) => parseInt(part, 10));
  const back = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return shiftDateString(dateStr!, -back);
}

function defaultPlannedDistanceFor(): number {
  return 0;
}

function isLegacyStatus(status: string | undefined): boolean {
  return typeof status === "string" && LEGACY_COMPLETED_STATUSES.has(status);
}

function templateBucket(
  templateId: string | undefined,
  deps: CompletionDeps
): "quality" | "easy" {
  if (!templateId) return "easy";
  const lookup = deps && deps.templateQualityBucket;
  if (!lookup) return "easy";
  return lookup[templateId] === "quality" ? "quality" : "easy";
}

/** The plan's race: by its type, or by a race template, swapped in or not. */
function isRaceDay(runDay: ScheduledRunDay, deps: CompletionDeps): boolean {
  if (runDay.type === "race") return true;
  const isRaceTemplate = deps && deps.isRaceTemplate;
  return (
    !!isRaceTemplate && isRaceTemplate(runDay.userOverride || runDay.templateId)
  );
}

function distanceAndBucketOk(
  runDay: ScheduledRunDay,
  saved: SavedRunLike,
  deps: CompletionDeps
): boolean {
  /* A treadmill run is not the race: its distance is typed in, and the
     server's race-day rule (`isStrictRaceRun`) refuses it, so the race day
     goes on to read as missed (`race_no_show`). It fills no race day here
     either, and shows as an extra. A manual entry, from someone who raced
     without their phone, still fills it. */
  if (isTreadmillRun(saved) && isRaceDay(runDay, deps)) return false;
  const plannedDistanceFor =
    (deps && deps.plannedDistanceFor) || defaultPlannedDistanceFor;
  const plannedDistance = plannedDistanceFor(runDay);
  /* `userOverride || templateId` — a swapped day is the session the user
     actually chose, and the bucket has to agree with the other two reads of
     the day's identity: the race short-circuit below already resolves this
     way, and `plannedDistanceFor` began doing so in #1834. Until then the
     bucket alone read `templateId`, so swapping an easy day to a tempo left
     it completable by any easy-paced run (and swapping a tempo down to easy
     kept a pace bar the user had explicitly removed). */
  const bucket = templateBucket(runDay.userOverride || runDay.templateId, deps);

  if (plannedDistance > 0) {
    const ratio =
      typeof saved.distance === "number" ? saved.distance / plannedDistance : 0;
    const needed = isRaceDay(runDay, deps)
      ? RACE_DISTANCE_RATIO
      : GENERAL_DISTANCE_RATIO;
    if (ratio < needed) return false;
  }

  if (bucket === "quality") {
    /* Q1 P4 short-circuit: race day completes regardless of pace bucket.
       You can run your race as a pacer, on a bad day, or as a fun run —
       it is still the race, and gating it on pace is how a genuine race
       day gets left incomplete.

       Was UNREACHABLE until 2026-07-26: it compared BOTH operands to the
       literal "race". `runDay.templateId` is a RUN_TEMPLATES id (`5k_race`
       … `marathon_race`) and `saved.templateId` was undefined for every
       real run, because the useClaimMap adapter read a plain `templateId`
       that saved-run docs do not carry. Detection is by template TYPE via
       the injected predicate now.

       Then it was reachable but still WRONG for most real races, because
       it also required the SAVED run to be race-templated. `actualTemplateId`
       is only set when the run was launched from the scheduled slot
       (`freeformPlanMetadata` writes null), so anyone who taps Start run on
       the start line — the obvious race-morning behaviour — saved a run with
       no template. That fell through to the pace bar, which is 270 s/km:
       a 42.2 km finish on the right date at 5:30/km read as "easy" and left
       race day blank. Only a sub-4:30/km amateur was unaffected, which
       inverts who the leniency was written for.

       The runDay side alone is the right test. The distance gate above has
       already run, and every race template carries a `targetDistanceKm`
       (5 / 10 / 21.1 / 42.2), so reaching here at all means ≥95% of the race
       distance on the race date — a far stronger signal than a template tag,
       and one that is present exactly when the tag is not. Dropping the
       conjunct only ever ADDS claims, and only inside a race day that
       already cleared distance. */
    const isRaceTemplate = deps && deps.isRaceTemplate;
    if (
      isRaceTemplate &&
      isRaceTemplate(runDay.userOverride || runDay.templateId)
    ) {
      return true;
    }
    /* A run done as a quality session is one, whatever its average pace
       (PR-J-Q1's STATUS line, under Pgm7 A5). A tempo's or an
       interval session's warm-up and cool-down put the whole run's
       average over the pace bar below for nearly every runner: none of
       the 86 such sessions the training-engine simulator ran counted
       (F13). The bar stays for a run with no session type, freeform or
       from Health. */
    const isQualityRun = deps && deps.isQualityRun;
    if (isQualityRun && isQualityRun(saved)) return true;
    const paceBucketFor = deps && deps.paceBucketFor;
    if (!paceBucketFor) return false;
    if (paceBucketFor(saved) !== "quality") return false;
  }

  return true;
}

function compareRunDays(a: ScheduledRunDay, b: ScheduledRunDay): number {
  const di = (a.dayIndex ?? 0) - (b.dayIndex ?? 0);
  if (di !== 0) return di;
  const aId = a.id || "";
  const bId = b.id || "";
  if (aId < bId) return -1;
  if (aId > bId) return 1;
  return 0;
}

function createdAtSeconds(c: SavedRunLike["createdAt"]): number | null {
  if (!c) return null;
  if (
    typeof c === "object" &&
    "seconds" in c &&
    typeof c.seconds === "number"
  ) {
    return c.seconds;
  }
  if (c instanceof Date) return Math.floor(c.getTime() / 1000);
  if (typeof c === "number") return c;
  return null;
}

function compareSavedRuns(a: SavedRunLike, b: SavedRunLike): number {
  const aSec = createdAtSeconds(a.createdAt);
  const bSec = createdAtSeconds(b.createdAt);
  if (aSec !== null && bSec !== null && aSec !== bSec) {
    return aSec - bSec;
  }
  const aDate = a.date || "";
  const bDate = b.date || "";
  if (aDate !== bDate) return aDate < bDate ? -1 : 1;
  const aId = a.id || "";
  const bId = b.id || "";
  if (aId < bId) return -1;
  if (aId > bId) return 1;
  return 0;
}

/**
 * Compute the claim map for a set of runDays against saved runs +
 * manual completions. This is the full contract — the JS "source" this
 * doc used to defer to was deleted in #1733 (see the module header).
 */
export function computeClaims(
  runDays: ScheduledRunDay[],
  savedRuns: SavedRunLike[],
  manualCompletions: Record<string, ManualCompletion>,
  _today: string,
  deps: CompletionDeps
): Map<string, ClaimState> {
  const claimMap = new Map<string, ClaimState>();
  const manual = manualCompletions || {};

  for (const rd of runDays) {
    const id = rd.id || "";
    if (!id) continue;
    const legacyCompleted = isLegacyStatus(rd.status);
    const manualCompleted = !!manual[id];
    claimMap.set(id, {
      claimedSavedRunId: undefined,
      manualCompleted,
      legacyCompleted,
    });
  }

  const eligible = runDays.filter(
    (rd) => !!rd.id && !isLegacyStatus(rd.status)
  );

  const sortedRunDays = eligible.slice().sort(compareRunDays);
  const sortedSavedRuns = savedRuns.slice().sort(compareSavedRuns);

  const claimedSavedRunIds = new Set<string>();

  function tryClaimPhase(
    matchPredicate: (rd: ScheduledRunDay, saved: SavedRunLike) => boolean
  ): void {
    for (const rd of sortedRunDays) {
      const entry = claimMap.get(rd.id!);
      if (!entry || entry.claimedSavedRunId) continue;
      for (const saved of sortedSavedRuns) {
        if (claimedSavedRunIds.has(saved.id)) continue;
        if (!matchPredicate(rd, saved)) continue;
        if (!distanceAndBucketOk(rd, saved, deps)) continue;
        entry.claimedSavedRunId = saved.id;
        if (saved.date) entry.claimedRunDate = saved.date;
        claimedSavedRunIds.add(saved.id);
        break;
      }
    }
  }

  /* Phase 0: the person's own word. A planned run they counted an earlier
     run of the week for ("Count Monday's run for this", Eng2 call 2) takes
     that run, past every bar: it is their choice, not the app's guess
     (PR-J-Q1 P1 still holds for the app). A pairing whose run is not among
     the runs read stays a mark by hand: the run not being loaded is no
     proof it is gone. Never a race, which only its own run on its date
     completes (Q1 P4). */
  for (const rd of sortedRunDays) {
    const entry = claimMap.get(rd.id!);
    const pairedId = manual[rd.id!]?.savedRunId;
    if (!entry || !pairedId || isRaceDay(rd, deps)) continue;
    if (claimedSavedRunIds.has(pairedId)) continue;
    const paired = sortedSavedRuns.find((saved) => saved.id === pairedId);
    if (!paired) continue;
    entry.claimedSavedRunId = pairedId;
    if (paired.date) entry.claimedRunDate = paired.date;
    claimedSavedRunIds.add(pairedId);
  }

  /* Phase 0b: a run started from a planned run's own card is that run, on
     whichever day of its week it was run (Eng2 call 2, C3), as long as it
     clears the plan's bar as any run does. A race is its date's alone. */
  tryClaimPhase((rd, saved) => {
    if (!rd.id || saved.scheduledRunId !== rd.id) return false;
    if (!rd.date || !saved.date) return true;
    if (isRaceDay(rd, deps)) return rd.date === saved.date;
    // D4: Sunday's long run put on Monday, and run on its Sunday after all.
    if (rd.carried?.from === saved.date) return true;
    return mondayOf(rd.date) === mondayOf(saved.date);
  });

  // Phase 1: same-date matches
  tryClaimPhase((rd, saved) => {
    if (!rd.date || !saved.date) return false;
    return rd.date === saved.date;
  });

  // Phase 2: date+1 matches (day-late). Not a race: the server reads the
  // race date alone, so a run the day after is not the race (C4).
  tryClaimPhase((rd, saved) => {
    if (!rd.date || !saved.date) return false;
    if (isRaceDay(rd, deps)) return false;
    const plannedKey = dateKey(rd.date);
    const savedKey = dateKey(saved.date);
    if (plannedKey === null || savedKey === null) return false;
    return saved.date === shiftDateString(rd.date, 1);
  });

  return claimMap;
}

export function isRunDayComplete(
  runDayId: string,
  claimMap: Map<string, ClaimState>
): boolean {
  const entry = claimMap.get(runDayId);
  if (!entry) return false;
  return (
    !!entry.claimedSavedRunId || entry.manualCompleted || entry.legacyCompleted
  );
}

/**
 * PR-J Q2 P24 — Dominant completion source for a runDay's ✅.
 *
 * Q2 P24 calls for a "visually distinct manual ✅ vs real ✅"
 * across RunWeekStrip + DayPeekCard + DayActionSheet — the user
 * needs to know whether the slot is checked because a real GPS run
 * matched it, or because they tapped Mark complete (manual). Legacy
 * docs (pre-soft-link-reframe completed_*) read as "real" — they
 * represent actual user activity recorded under the old writer.
 *
 * Order of precedence when multiple sources are set on the same
 * entry:
 *   1. `claimedSavedRunId` → "real" (organic saved-run match — the
 *      strongest signal, since it means an actual run landed in
 *      the date window + passed the distance + bucket gates).
 *   2. `legacyCompleted` → "real" — pre-reframe docs are also
 *      actual activity; bucketed alongside organic for UI purposes.
 *   3. `manualCompleted` → "manual" — explicit user-intent without
 *      a matching saved run.
 *   4. None set → null (slot is not completed).
 *
 * Returns null for an entry that isn't in the map at all. Pure
 * lookup; safe to call from render.
 */
export type CompletionKind = "real" | "manual" | null;

export function getCompletionKind(
  runDayId: string,
  claimMap: Map<string, ClaimState>
): CompletionKind {
  const entry = claimMap.get(runDayId);
  if (!entry) return null;
  if (entry.claimedSavedRunId || entry.legacyCompleted) return "real";
  if (entry.manualCompleted) return "manual";
  return null;
}
