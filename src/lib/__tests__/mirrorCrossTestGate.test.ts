/**
 * Mirror + reachability gate (D4; reachability added 2026-07-11).
 *
 * ── Part 1: mirror classification (original D4 gate) ──────────────────
 * Several `functions/*.js` modules are hand-maintained TS↔JS *equality
 * mirrors* of a `src/lib` / `src/features` source — the server copy MUST
 * return identical output for identical input. The only thing that
 * historically bound them was a "keep in lockstep" *comment*; the fix has
 * been a `*.cross.test` per mirror. This half scans the functions tree for
 * mirror-declaring language and fails if a flagged module is neither PINNED
 * to a cross-test nor consciously classified as not-an-equality-mirror.
 *
 * ── Part 2: reachability (why this half exists) ───────────────────────
 * Part 1 asks "is this pinned?" — never "does the pinned code RUN?" That
 * gap shipped a textbook failure: `functions/lib/scheduledRunCompletion.js`
 * was a port of the client's run-completion rule, covered by BOTH a unit
 * suite (510 lines) and an equality cross-test, and `require`d by NOTHING.
 * The rule that actually ran was a third, unpinned implementation inlined
 * in `functions/index.js` — and the pinned port could never have replaced
 * it, because it reads `templateId` while raw Firestore docs carry
 * `actualTemplateId`. Two copies were pinned to each other; neither was the
 * running copy; the fixtures were written in a shape only the client
 * produces. Green CI, zero protection. (See ADR-0008.)
 *
 * So: a domain module must be reachable from production code, or say why
 * not. Two markers, because "test-only" has two legitimate meanings and
 * collapsing them lets rot hide behind a valid annotation:
 *
 *   `@oracle`   — test-only BY DESIGN, permanently. A declaration or
 *                 reference implementation whose whole job is to be read
 *                 by a parity test (e.g. `profileFieldRegistry.ts`, whose
 *                 purpose is to be the pinned field list). No expiry, no
 *                 follow-up owed.
 *   `@unwired:` — written ahead of its wiring; DEBT. Must carry a reason
 *                 on the same line so it reads as owed work, not as design.
 *
 * Anything genuinely orphaned should be DELETED, not annotated. If you
 * find yourself reaching for a marker to silence this gate on code nobody
 * calls and nobody intends to call, that is the gate working.
 *
 * Detection is deliberately shallow — "is this module's specifier
 * referenced by any non-test file?" — not a real transitive import graph.
 * That is exactly the check that surfaced every instance above, it needs no
 * build step, and the cases it misses (a module reachable only from other
 * dead code) are ones a graph walk would also have to special-case.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join, basename } from "node:path";
import { moduleHeader } from "./reachabilityMarkers";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");

// Strong mirror-declaring phrases a future author is likely to write.
// Widened 2026-08-08: "mirror of" alone missed two real declarations that
// authors phrased differently — badgeRules' "these ids mirror the client
// catalogue" and activeDates' "Mirrors the client's computeActiveDateSet"
// (the latter had ALSO drifted on run eligibility by the time it was
// found). The added alternatives target client-mirroring language
// specifically; bare "mirrors the X pattern" style references stay
// unflagged on purpose.
//
// The `mirrors? src/...` alternative was added after the plainest phrasing of
// all turned out to be invisible: `functions/profanityFilter.js` opens
// "Mirrors src/lib/profanityFilter.ts exactly: same library, same predicate
// semantics" and matched NOTHING above — `mirrors? the client` wants the word
// "client", and this author named the path instead. A module can hardly
// declare itself a mirror more clearly, and the gate walked past it. Naming
// the counterpart by PATH is the more precise habit, so it was the better
// phrasing being punished.
// The `src/` alternative was then loosened from "immediately follows
// `mirrors`" to "follows within a short span", because the plainest English
// sentence still slipped through: `functions/adminAuth.js` says "the
// client-side mirror in src/lib/adminAuth.ts". One word — "in" — between the
// noun and the path, and the previous form saw nothing. That is the FOURTH
// distinct phrasing to escape this detector, and the shape of the misses is
// consistent: each one names its counterpart more precisely than the phrasings
// that were caught. The span is capped and stops at a full stop so it cannot
// run across sentences into an unrelated path mention.
// The SIXTH phrasing: `functions/lib/stateTransition.js` opens "Client
// parity: src/features/program/stateTransition.ts." — it names its
// counterpart by path, as the best of these always do, and uses "parity"
// as a noun without the word "seam". Every previous miss has had that
// same shape, which is the argument for the structural detector below:
// the prose one is patched once per author, after the fact.
const MIRROR_RE =
  /mirror of|mirrors? (?:the )?client|ids mirror the|to mirror `|in lockstep|keep .{0,24}in lockstep|MUST return identical|identical output|parity seam|parity:\s*src\/[\w./-]+|mirror(?:s|ing)?\b[^.\n]{0,40}?\bsrc\/[\w./-]+/i;

// Escape hatches. `@unwired` requires a reason after the colon.
//
// Both are read from the MODULE HEADER only (`moduleHeader`), because both
// make a claim about the whole module. `symbolReachability` also honours a
// per-symbol `@oracle` on an individual export's JSDoc; matching anywhere
// in the file would let one such marker quietly take its entire module out
// of this gate too.
const ORACLE_RE = /@oracle\b/;
const UNWIRED_RE = /@unwired:\s*\S/;

// Scan functions/*.js and functions/lib/*.js (skip tests, scripts, node_modules).
function functionsJsFiles(): string[] {
  const out: string[] = [];
  for (const dir of ["functions", "functions/lib"]) {
    const abs = resolve(repoRoot, dir);
    if (!existsSync(abs)) continue;
    for (const name of readdirSync(abs)) {
      if (!name.endsWith(".js")) continue;
      out.push(`${dir}/${name}`);
    }
  }
  return out;
}

// Mirror file → its cross-test (relative to repo root). Each must exist.
const PINNED: Record<string, string> = {
  // The streak and review reminders' one switch and time (App1 Q26). Both
  // copies run: the app's schedules the phone's copy and draws the switch,
  // the server's decides whether the push goes and at what hour. A basename
  // pair with src/lib/reminderChoices.ts.
  "functions/lib/reminderChoices.js":
    "src/lib/__tests__/reminderChoices.cross.test.ts",
  // A reminder ignored three times running goes quiet (App1 Q62). Both
  // halves run: the server counts the streak and review pushes, the app
  // writes the answers the server reads and reads the quiet marks the
  // server writes. A basename pair with src/lib/reminderAttention.ts.
  "functions/lib/reminderAttention.js":
    "src/lib/__tests__/reminderAttention.cross.test.ts",
  // A post's photos (Soc15 call 2): the server's limit of four, its photo
  // id rule and its "this post's own upload" URL check are held to the
  // app's and the rules' by the paths cross-test. The rest of each module
  // (the client's reader and alt text, the server's folder cleanup) has no
  // counterpart on the other side.
  "functions/lib/postPhotos.js":
    "src/lib/__tests__/postPhotoPaths.cross.test.ts",
  // The photo detail's cap: the field stops where analyzeFood starts
  // refusing.
  "functions/lib/foodPhotoDetail.js":
    "src/lib/__tests__/foodPhotoDetail.cross.test.ts",
  "functions/lib/workoutSetRecord.js":
    "src/features/program/__tests__/workoutSetRecord.cross.test.ts",
  // The lifter's kit (engine audit S6 to S8): the server moves a load to
  // new reps for a training block and a lift added or replaced on Train,
  // and what it writes is what Train shows.
  "functions/lib/loadKit.js":
    "src/features/program/__tests__/loadKit.cross.test.ts",
  // Optimistic-concurrency merge for the programme command boundary. The
  // cross-test is not named `*.cross.test.ts` — it is the last case in
  // `trustedState.test.ts`, which requires the server module and compares
  // `mergeChangedFields` outcomes (conflict path included) against the
  // client's. That pin was real and the gate could not see it: this module
  // was the only basename-paired mirror outside both lists.
  "functions/lib/stateTransition.js":
    "src/features/program/__tests__/trustedState.test.ts",
  "functions/performanceEngine.js":
    "src/lib/__tests__/performanceEngineParity.cross.test.ts",
  "functions/lib/perfScoring.js":
    "src/lib/__tests__/performanceEngineParity.cross.test.ts",
  "functions/lib/runModeResolution.js":
    "src/lib/__tests__/runModeResolution.cross.test.ts",
  "functions/lib/runEligibility.js":
    "src/lib/__tests__/runEligibility.cross.test.ts",
  "functions/lib/firstWeekActivation.js":
    "src/lib/__tests__/firstWeekActivation.cross.test.ts",
  // Moderation predicate. BOTH copies run — the client for composer feedback,
  // the server as the trust boundary a curl request cannot bypass — so per
  // this file's own rule that is a cross-test, not an exemption.
  "functions/profanityFilter.js":
    "src/lib/__tests__/profanityFilterMirror.cross.test.ts",
  // The sentences a refused comment or name reads. The client says them when
  // it catches the text first, the callables when they refuse it; one
  // person, one sentence either way.
  "functions/lib/objectionableText.js":
    "src/lib/__tests__/profanityFilterMirror.cross.test.ts",
  // The hate terms both filters add to leo-profanity's list, written by hand
  // on each side, so the lists are compared as well as the corpus.
  "functions/lib/hateTerms.js":
    "src/lib/__tests__/profanityFilterMirror.cross.test.ts",
  // Report targets: the types and id shapes the server validates, which the
  // client builds (REPORT_TARGET_TYPES, reportTargetIds.ts). A mismatch
  // refuses every report of that kind.
  "functions/lib/reportTargets.js":
    "src/lib/__tests__/reportTargets.cross.test.ts",
  // The report alert email's labels mirror the report form's
  // (src/lib/reportCategories.ts), so the owner reads the reason the
  // reporter picked.
  "functions/lib/reportAlert.js":
    "src/lib/__tests__/reportTargets.cross.test.ts",
  "functions/lib/nutritionPhase.js":
    "src/lib/__tests__/nutritionPhaseMirror.cross.test.ts",
  // Admin allowlist. BOTH copies run — the server as the trust boundary on
  // every moderation callable, the client to decide whether the moderation
  // link renders — so a cross-test, not an exemption. The two read different
  // env vars, so the test drives both from one string and compares the
  // parse + membership semantics that were hand-written twice.
  "functions/adminAuth.js": "src/lib/__tests__/adminAuthMirror.cross.test.ts",
  // Activity notification switches (S3). The server decides what is sent;
  // the client's copy decides what Settings shows each switch as. Both run.
  "functions/lib/notificationPreferences.js":
    "src/lib/__tests__/notificationPreferences.cross.test.ts",
  // The notification types the server sends, against the tray's list
  // (useNotifications), which drops a type it does not know.
  "functions/lib/socialFanout.js":
    "src/lib/__tests__/notificationTypes.cross.test.ts",
  // The reactions the callable takes, against the ones the comment sheet
  // offers; deletion reads the same list.
  "functions/lib/commentReactions.js":
    "src/lib/__tests__/commentReactions.cross.test.ts",
  // The longest comment both comment callables take, against the box's
  // maxLength. A basename pair with src/lib/commentLimit.ts.
  "functions/lib/commentLimit.js":
    "src/lib/__tests__/commentLimit.cross.test.ts",
  // Soc15's live pulse: the server counts each session in `pulse/{its
  // date}`; the app reads `pulse/{its local today}` and its `sessions`.
  // A basename pair with src/lib/pulse.ts.
  "functions/lib/pulse.js": "src/lib/__tests__/pulse.cross.test.ts",
  // A shared post's public page (App1 Q51): the server writes the post's
  // figures and its cut route into the page, and src/lib/publicPost.ts
  // reads them. A basename pair; the cross-test feeds the one to the other.
  "functions/lib/publicPost.js": "src/lib/__tests__/publicPost.cross.test.ts",
  // The page's map, cut on the server with copies of the app's haversine
  // (src/lib/gps.ts) and isOutdoorGpsRun (src/lib/runGuards.ts), which the
  // same cross-test holds to the app's.
  "functions/lib/publicRoute.js": "src/lib/__tests__/publicPost.cross.test.ts",
  // A shared card's page (Soc17 call 1): the server writes the card into
  // the page and src/lib/sharedCardPage.ts reads it. A basename pair; the
  // cross-test feeds the sheet's copy to the server and the server's page
  // to the reader.
  "functions/lib/sharedCardPage.js":
    "src/lib/__tests__/sharedCards.cross.test.ts",
  // Run26 call 3: a segment's stretch rule and name refusals, which the
  // maker says before asking. A basename pair with src/lib/segments.ts;
  // the cross-test drives segments.js and segmentGeometry.js both.
  "functions/lib/segments.js": "src/lib/__tests__/segments.cross.test.ts",
  "functions/lib/segmentGeometry.js":
    "src/lib/__tests__/segments.cross.test.ts",
  // Feed schema: writer output, both client query constraints and the read
  // rule must agree or the Following feed is either refused or leaks legacy rows.
  "functions/lib/feedIndex.js": "src/lib/__tests__/feedIndex.cross.test.ts",
  // A renamed run's name, cut for its post as the rename sheet cuts it.
  "functions/lib/runRename.js": "src/lib/__tests__/runRename.cross.test.ts",
  // A corrected workout's post exercise summary, formatted in kg as initial
  // post creation formats it (`src/lib/exerciseSummary.ts`).
  "functions/lib/workoutCorrections.js":
    "src/lib/__tests__/workoutCorrections.cross.test.ts",
  "functions/lib/validatePlanPayload.js":
    "src/features/program/__tests__/validatePlanPayload.cross.test.ts",
  "functions/lib/challengeTiers.js":
    "src/features/challenges/__tests__/challengeTiers.cross.test.ts",
  // Soc15: the medal the server writes and the one the app reads (its
  // summary, and the finale card's own) must be the same medal.
  "functions/lib/medals.js":
    "src/features/challenges/__tests__/medals.cross.test.ts",
  // Soc15 call 3: a league standing's planned sessions, the server copy of
  // trainingWeek.ts's count, and the league's ranking and zones, which the
  // page draws.
  "functions/lib/leaguePlanned.js":
    "src/lib/__tests__/leaguePlanned.cross.test.ts",
  "functions/lib/leagueRules.js":
    "src/features/league/__tests__/leagueRules.cross.test.ts",
  // Packet 18 — CF programme reducer mirrors the client run-day transition
  // table + status helpers (programTypes.ts LEGAL_TRANSITIONS /
  // scheduledRunStatus.ts). Pinned by the cross-test below.
  "functions/lib/programCommands.js":
    "src/features/program/__tests__/programCommands.cross.test.ts",
  // Packet 18 — CF bodyweight id set mirrors the catalog's Bodyweight rows.
  "functions/lib/bodyweightExerciseIds.js":
    "src/features/program/__tests__/bodyweightExerciseIds.cross.test.ts",
  // CF timed-exercise id set mirrors src/features/program/repUnits.ts. It was
  // a private const inside programCommands.js — which is why THIS gate never
  // saw it, and why it drifted two ids behind the client unnoticed.
  "functions/lib/timedExerciseIds.js":
    "src/features/program/__tests__/timedExerciseIds.cross.test.ts",
  // Packet 18 — CF catalog id→name mirror (add/replace derive exercise names).
  "functions/lib/exerciseCatalog.js":
    "src/features/program/__tests__/exerciseCatalog.cross.test.ts",
  // Packet 18 — CF movement-category inference mirrors the client.
  "functions/lib/exerciseMovementCategory.js":
    "src/features/program/__tests__/exerciseMovementCategory.cross.test.ts",
  // Packet 18 — CF ProgramExercise builder mirrors normalizeExercise.
  "functions/lib/programExerciseBuilder.js":
    "src/features/program/__tests__/programExerciseBuilder.cross.test.ts",
  // Packet 18 — CF calorie engine mirrors src/lib/workoutBurn.ts.
  "functions/lib/workoutBurn.js":
    "src/features/program/__tests__/workoutBurn.cross.test.ts",
  // PROGRAM-DELOAD-01 — CF deload transform mirrors programEngine.ts
  // applyDeload.
  "functions/lib/deloadEngine.js":
    "src/features/program/__tests__/deloadEngine.cross.test.ts",
  // H19 — the calendar week an easier or lighter week's snapshot belongs
  // to, and whether a snapshot is this week's. Both copies run: the
  // server's holds the Undo, the refusal of a second easier week and the
  // commands' week cursor; the app's offers the Undo, counts a lighter
  // week taken, carries a snapshot through a plan save and drops one at
  // the rollover. A basename pair with src/features/program/reductionWeek.ts.
  "functions/lib/reductionWeek.js":
    "src/features/program/__tests__/reductionWeek.cross.test.ts",
  // One-off run move — the copy inside the command transaction is the one
  // that decides where the run is actually stored.
  "functions/lib/runReschedule.js":
    "src/features/program/__tests__/runReschedule.cross.test.ts",
  // Blk2 — the goal-prescription engine a training block applies at start
  // and un-applies at release. The server copy is the one that decides what
  // a block actually writes.
  "functions/lib/represcribe.js":
    "src/features/program/__tests__/represcribe.cross.test.ts",
  // Lift4 (5) — the role table a block's re-prescription reads its sets and
  // reps from, with the catalogue's isolation and 12–20 id lists.
  "functions/lib/roleTable.js":
    "src/features/program/__tests__/roleTable.cross.test.ts",
  // Race-template ids — data-list mirror of the race-TYPE RUN_TEMPLATES
  // entries. Same shape as spaceIds below: the server cannot import the
  // catalogue, so the list is pinned set-equal instead.
  "functions/lib/raceTemplateIds.js":
    "src/lib/__tests__/raceTemplateIds.cross.test.ts",
  // Spc1 PR4 — data-list mirror (space ids), not a function mirror;
  // the set-equality parity pin lives in the spaceDefs config test.
  "functions/lib/spaceIds.js":
    "src/features/spaces/__tests__/spaceDefs.test.ts",
  // SOCIAL-FOCUS-01 — the weekly-focus enum + supporter bound mirror
  // the client schema contract (goalSpaceTypes.ts).
  "functions/lib/goalSpaceCheckIn.js":
    "src/features/goalSpace/__tests__/weeklyFocus.cross.test.ts",
  // Run26 call 4: a Circle's meet-ups. The sports, the three lengths, the
  // windows and the cap the plan sheet holds are the server's, and each
  // server refusal reads in words. The rest of each module (the server's
  // writes and sweeps, the client's reading of who is going) has no
  // counterpart on the other side.
  "functions/lib/circleMeetups.js":
    "src/features/goalSpace/__tests__/circleMeetups.cross.test.ts",
  // Milestone-badge award ids/thresholds mirror the client catalogue's
  // ids + description prose (BADGE_DEFINITIONS renders ONLY known ids —
  // an unknown award is silently invisible).
  "functions/lib/badgeRules.js":
    "src/features/streaks/__tests__/badgeCatalogueParity.cross.test.ts",
  // Streak-nudge active-date derivation mirrors the client's
  // computeActiveDateSet (incl. the run-eligibility boundary — the half
  // that had already drifted when this pin was added).
  "functions/lib/activeDates.js":
    "src/features/streaks/__tests__/activeDatesParity.cross.test.ts",
  // Weekly-run-target resolution inside fellBehindRatio mirrors
  // getWeeklyRunTarget's ??-semantics (explicit 0 authoritative).
  "functions/lib/fellBehindWeek.js":
    "src/lib/__tests__/weeklyRunTargetParity.cross.test.ts",
  // HOME-MEALS-01 — the soft-delete predicate. Both copies run: the client
  // for every meals reader, the server for the PI adherence pass.
  "functions/lib/mealDocs.js":
    "src/lib/__tests__/mealActiveSingleSource.test.ts",
  // F5c's 30 days. Both copies run: the server's purge deletes the meal,
  // and Recently deleted meals says how long each one has left. A basename
  // pair with src/lib/mealPurge.ts; the cross-test runs the real job.
  "functions/lib/mealPurge.js": "src/lib/__tests__/mealPurge.cross.test.ts",
  // Effective subscription tier. The SERVER copy is the one that spends
  // money (Vertex scan quota, adherence target); the client
  // copy decides what is offered. Invisible to this gate until 2026-08-22 —
  // its header says "mirrors client getSubscriptionInfo" and the detector
  // wanted the definite article. See PHRASINGS below.
  "functions/helpers.js":
    "src/lib/__tests__/subscriptionTierMirror.cross.test.ts",
  // Which calorie target the server scores adherence against — the RUNNING
  // copy of adaptiveTarget.ts's resolveTargetSource. Also invisible until
  // 2026-08-22: it writes "mirroring src/lib/adaptiveTarget.ts", and the
  // detector matched only "mirror"/"mirrors", not the gerund.
  "functions/lib/calorieTargetResolution.js":
    "src/lib/__tests__/adaptiveTargetMirror.cross.test.ts",
  // The race taper's calorie move (Nutr4 STATUS 2026-11-28). The client's
  // resolveTaper decides what Food shows; this copy decides what a race
  // week is scored against (`taperedScoringTarget`). A basename pair with
  // src/lib/taperNutrition.ts; the cross-test drives both day by day.
  "functions/lib/taperNutrition.js":
    "src/lib/__tests__/taperScoringTolerance.cross.test.ts",
  // Daily AI-scan limits. The cross-test predates this entry by months —
  // the mirror was declared only on the CLIENT side (subscription.ts's
  // "Mirror of functions/lib/aiScanQuota.js DAILY_LIMITS"), and a scan of
  // the functions tree cannot see that by construction. The server file now
  // declares it too, which is what makes this entry reachable.
  "functions/lib/aiScanQuota.js":
    "src/lib/__tests__/aiScanQuota.parity.cross.test.ts",
  // Permission before food goes to AI. BOTH copies run: the client decides
  // whether a photo or typed meal is sent to Gemini, the server whether
  // analyzeFood / analyzeFoodText answer. One stored answer, read alike.
  "functions/lib/aiConsent.js": "src/lib/__tests__/aiConsent.cross.test.ts",
  // The agreement to store health details (Priv1 call 1). BOTH copies
  // run: the client decides whether the app opens on the agreement and
  // what setup sends, the server whether completeOnboarding saves the
  // plan. One stored answer, read alike, and the rules' version beside it.
  "functions/lib/healthConsent.js":
    "src/lib/__tests__/healthConsent.cross.test.ts",

  // The email consent record (App1 Q55). Both copies run: the app's draws
  // the switches and names the words a yes is given to; the server's writes
  // the record and decides, before every send, whether an email may go. A
  // basename pair with src/lib/emailConsent.ts.
  "functions/lib/emailConsent.js":
    "src/lib/__tests__/emailConsent.cross.test.ts",
  // The weekly review email's food days and week dates (App1 Q55), so the
  // email never says a number or a week the review page contradicts.
  "functions/lib/weeklyReviewEmail.js":
    "src/lib/__tests__/weeklyReviewEmail.cross.test.ts",
  // MET Norway's weather symbols as the WMO codes src/lib/weather.ts reads
  // for the strip's icon and the pre-run tips. Not a copy of client logic,
  // but an agreement both sides must keep: a code the client does not know
  // draws a sun over snow and silences the snow tip, with both suites green.
  "functions/lib/metWeather.js":
    "src/lib/__tests__/weatherSymbols.cross.test.ts",
};

// Flagged by the heuristic but NOT a TS↔JS equality mirror — reason each.
const NOT_EQUALITY_MIRROR: Record<string, string> = {
  "functions/lib/setupCounts.js":
    "the two halves of one request, not two copies of a rule: the client " +
    "module sends a step's name once a launch, the server one validates it " +
    "and adds it to the day's totals; the step names they share are held " +
    "by each side's own tests",
  "functions/lib/healthWorkoutLedger.js":
    "server deletion trigger only marks an existing receipt; the client module " +
    "reserves exports, checks consent and reconciles native cleanup, so they " +
    "have different inputs and outputs rather than shared decision logic",
  "functions/lib/dateUtils.js":
    "intentionally UTC (server) vs local (client) — an equality pin would be WRONG",
  "functions/lib/challengeDefs.js":
    "consolidated server-owned definitions; no client copy to drift against",
  "functions/lib/programStateSanitizer.js":
    "server-only payload sanitiser, not a mirror of a client function; its " +
    "retired-key list is pinned to the client's by retiredProgramKeys.cross.test.ts",
  "functions/lib/pushConsent.js":
    "the client copy is deliberately SHAPE-only (types + defaults); the predicate " +
    "was deleted there on purpose after the tested copy turned out to be the dead " +
    "one. Both headers say so at length. Only one copy runs, so an equality pin " +
    "has nothing to pin — see the module header for the full reasoning.",
  "functions/lib/photoScreen.js":
    "server-only screening (SafeSearch, the refusal rule, deleting the file); the " +
    "client photoScreen.ts only calls the callable and names the refusal, so " +
    "there is no shared logic to pin",
  "functions/lib/streakNudge.js":
    "server-only; its header states 'no TS↔JS port to keep in lockstep'",
  "functions/index.js":
    "orchestrator; 'lockstep' refers to shared user-iteration, not a client mirror",
  "functions/lib/raceDayCompletion.js":
    "deliberate non-mirror (ADR-0008): server asks 'was this race run?' over RAW docs " +
    "(actualTemplateId, date-scoped ANY); client asks 'is this slot complete?' over a " +
    "NORMALISED SavedRunLike via the claim map. Different question, different shape — " +
    "an equality pin would be wrong, and pinning them is what produced the dead port.",
  "functions/lib/raceReconciliation.js":
    "server-only race-day decisions, moved verbatim out of index.js: its 'mirror' " +
    "lines name the client effects these replaced, which PR-L L5 deleted (no client " +
    "write path remains, useProgram.ts says), and the rule it calls in " +
    "runModeResolution.js, which is pinned in its own right",
};

/* ── Reachability ─────────────────────────────────────────────────── */

/** Domain-module roots whose files must be reachable from production. */
const REACHABILITY_ROOTS = [
  { dir: "src/lib", ext: ".ts", recurse: false },
  { dir: "src/features", ext: ".ts", recurse: true },
  { dir: "functions/lib", ext: ".js", recurse: false },
];

function isTestPath(p: string): boolean {
  return p.includes("__tests__") || /\.(test|spec)\.[cm]?[jt]sx?$/.test(p);
}

function walkFiles(absDir: string, ext: string, recurse: boolean): string[] {
  const out: string[] = [];
  if (!existsSync(absDir)) return out;
  for (const name of readdirSync(absDir)) {
    const abs = join(absDir, name);
    if (statSync(abs).isDirectory()) {
      if (recurse && name !== "__tests__")
        out.push(...walkFiles(abs, ext, true));
      continue;
    }
    if (!name.endsWith(ext) || name.endsWith(".d.ts")) continue;
    out.push(abs);
  }
  return out;
}

/**
 * Remove block and line comments so prose can't masquerade as an import.
 * Crude on purpose — it doesn't parse, so a `//` inside a string literal is
 * over-eaten. That only ever removes a potential match, which pushes toward
 * reporting MORE orphans: a CI failure, never a silent pass.
 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

/** Every non-test source file's contents, for specifier scanning. */
function productionSources(): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  // Walk `functions` WHOLE rather than enumerating its subdirectories. An
  // earlier version listed `functions/lib` plus the top-level `*.js` entry
  // points, and went stale the moment `functions/email/` was added — every
  // module reachable only from there read as an orphan.
  const roots = ["src", "functions", "scripts"];
  const seen = new Set<string>();
  const walk = (absDir: string) => {
    if (!existsSync(absDir)) return;
    for (const name of readdirSync(absDir)) {
      const abs = join(absDir, name);
      if (statSync(abs).isDirectory()) {
        if (name !== "__tests__" && name !== "node_modules") walk(abs);
        continue;
      }
      if (!/\.[cm]?[jt]sx?$/.test(name)) continue;
      if (isTestPath(abs) || seen.has(abs)) continue;
      seen.add(abs);
      out.push({ path: abs, text: readFileSync(abs, "utf8") });
    }
  };
  for (const r of roots) walk(resolve(repoRoot, r));
  return out;
}

describe("mirror cross-test gate", () => {
  const flagged = functionsJsFiles().filter((f) =>
    MIRROR_RE.test(readFileSync(resolve(repoRoot, f), "utf8"))
  );

  it("found the known mirror surface (sanity — heuristic still matches)", () => {
    // If this drops to ~0 the regex silently stopped matching; keep it honest.
    expect(flagged.length).toBeGreaterThanOrEqual(6);
  });

  it("recognises each phrasing authors have actually used", () => {
    /* A positive control on the DETECTOR, which the count above is too loose
       to provide. A gate cannot find its own blind spot by construction: when
       `MIRROR_RE` misses a file, that file simply is not flagged, nothing is
       unclassified, and everything stays green — which is exactly how
       `functions/profanityFilter.js` sat unpinned while opening with "Mirrors
       src/lib/profanityFilter.ts exactly". Narrowing the regex now fails HERE
       instead of passing silently.

       One entry per distinct phrasing, not per file. Adding a file only
       belongs here when it declares a mirror in a way none of these already
       covers. */
    const PHRASINGS: [string, string][] = [
      [
        "functions/profanityFilter.js",
        "Mirrors <path> — names the counterpart by path",
      ],
      ["functions/lib/perfScoring.js", "parity seam / client-mirroring prose"],
      [
        "functions/lib/runEligibility.js",
        "declared mirror of a client predicate",
      ],
      [
        "functions/adminAuth.js",
        'plain English — "the client-side mirror in <path>", noun and path separated',
      ],
      [
        "functions/helpers.js",
        '"mirrors client <fn>" — the definite article dropped',
      ],
      [
        "functions/lib/calorieTargetResolution.js",
        '"mirroring src/<path>" — the gerund, which `mirrors?` cannot match',
      ],
      [
        "functions/lib/stateTransition.js",
        '"Client parity: <path>" — parity as a noun, without "seam"',
      ],
    ];
    const missed = PHRASINGS.filter(([f]) => !flagged.includes(f)).map(
      ([f, why]) => `${f} (${why})`
    );
    expect(missed).toEqual([]);
  });

  it("every mirror-declaring functions module is PINNED or consciously classified", () => {
    const unclassified = flagged.filter(
      (f) => !(f in PINNED) && !(f in NOT_EQUALITY_MIRROR)
    );
    expect(
      unclassified,
      `These functions modules declare mirror language but are neither pinned ` +
        `to a *.cross.test nor classified as not-an-equality-mirror. Add a ` +
        `cross-test + a PINNED entry, or classify in NOT_EQUALITY_MIRROR with a ` +
        `reason: ${unclassified.join(", ")}`
    ).toEqual([]);
  });

  /* A detector that chases English loses once per author.
   *
   * Six phrasings have now escaped `MIRROR_RE`, and the shape of the misses
   * has been identical every time: the author named their counterpart MORE
   * precisely than the phrasings already covered, and was punished for it.
   * Each escape was patched after the fact, by someone who happened to look.
   *
   * There is a structural signal for most of the same surface, and it needs
   * no prose at all: a `functions/**.js` whose BASENAME also exists under
   * `src/` is a mirror pair by construction — that is how this repo names
   * them. Measured on the tree when this was written: thirteen such pairs,
   * twelve already PINNED or classified, and exactly one outside both lists
   * (`stateTransition.js`, now pinned above). Zero false positives.
   *
   * It does not REPLACE the prose detector, which catches the mirrors that
   * do not share a basename (`perfScoring.js` ↔ `performanceEngine.ts`,
   * `timedExerciseIds.js` ↔ `repUnits.ts`). The two overlap deliberately:
   * this one cannot be escaped by wording, that one cannot be escaped by
   * renaming a file. */
  it("every basename-paired functions module is PINNED or classified", () => {
    const srcBasenames = new Set<string>();
    const walkSrc = (absDir: string) => {
      for (const name of readdirSync(absDir)) {
        const abs = join(absDir, name);
        if (statSync(abs).isDirectory()) {
          if (["node_modules", "__tests__", "dist", "coverage"].includes(name))
            continue;
          walkSrc(abs);
        } else if (/\.tsx?$/.test(name) && !/\.(test|spec)\./.test(name)) {
          srcBasenames.add(name.replace(/\.tsx?$/, ""));
        }
      }
    };
    walkSrc(resolve(repoRoot, "src"));

    const paired = functionsJsFiles().filter((f) =>
      srcBasenames.has(basename(f, ".js"))
    );

    // Anti-vacuity: a broken walk would report zero pairs and pass forever.
    expect(paired.length).toBeGreaterThanOrEqual(12);

    const unclassified = paired.filter((f) => {
      const text = readFileSync(resolve(repoRoot, f), "utf8");
      return (
        !(f in PINNED) &&
        !(f in NOT_EQUALITY_MIRROR) &&
        !ORACLE_RE.test(moduleHeader(text)) &&
        !UNWIRED_RE.test(moduleHeader(text))
      );
    });
    expect(
      unclassified,
      `These functions modules share a basename with a src/ module — this ` +
        `repo's own naming convention for a mirror pair — but are neither ` +
        `pinned to a cross-test nor classified. Add a cross-test + a PINNED ` +
        `entry, classify in NOT_EQUALITY_MIRROR with a reason, or mark the ` +
        `header @oracle / @unwired: <reason>: ${unclassified.join(", ")}`
    ).toEqual([]);
  });

  it("every PINNED cross-test file exists", () => {
    const missing = Object.entries(PINNED)
      .filter(([, test]) => !existsSync(resolve(repoRoot, test)))
      .map(([mirror, test]) => `${mirror} → ${test}`);
    expect(missing, `PINNED cross-tests that don't exist`).toEqual([]);
  });

  it("every PINNED cross-test actually LOADS the module it claims to pin", () => {
    /* The existence check above is the ADR-0008 mistake in miniature: it
       proves a FILE is there, never that the file reaches the code. A pin
       whose test was gutted, renamed onto a different module, or written
       against a re-implementation stays green — which is exactly how
       `scheduledRunCompletion.js` sat pinned, tested, and `require`d by
       nothing while a third copy did the work.

       Structural, so it costs nothing and chases no English: the named test
       must carry an import/require specifier ending in the module's
       basename. It cannot prove the test EXERCISES the module meaningfully
       — no cheap check can — but "the pin names a file that never loads
       it" is the failure that has actually happened here, twice. */
    const notLoaded: string[] = [];
    for (const [mirror, test] of Object.entries(PINNED)) {
      const abs = resolve(repoRoot, test);
      if (!existsSync(abs)) continue; // reported by the test above
      const base = basename(mirror, ".js");
      const spec = new RegExp(`["'\`][^"'\`]*[/]${base}(\\.js)?["'\`]`);
      if (!spec.test(stripComments(readFileSync(abs, "utf8")))) {
        notLoaded.push(`${mirror} → ${test}`);
      }
    }
    expect(
      notLoaded,
      `These cross-tests are named as the pin for a functions module but ` +
        `never import or require it. Either the pin points at the wrong ` +
        `test, or the test stopped loading the copy that runs`
    ).toEqual([]);
  });

  it("classifications stay honest (no entry for a deleted file)", () => {
    const gone = [
      ...Object.keys(PINNED),
      ...Object.keys(NOT_EQUALITY_MIRROR),
    ].filter((f) => !existsSync(resolve(repoRoot, f)));
    expect(gone, `Classified files that no longer exist`).toEqual([]);
  });
});

describe("reachability gate — a pinned module must be the RUNNING module", () => {
  /* Every source is read through once, here, and never again per module.
     `isReachable` asked each of a few hundred modules against every
     source, stripping that source's comments and running a regex over it
     each time, so its cost was modules × sources and grew with the
     codebase: 21 s alone, and past its 30 s ceiling on a loaded runner
     (the scheduled runs of 5 and 6 December 2026). The comments are now
     stripped once, and what each source names is indexed: for every
     quoted path, the segment after its last slash ("@/lib/foo" names
     foo). A module is reachable when a source other than itself names
     its basename, which is the question the regex asked. */
  const QUOTE = /["'`]/;
  const sources = productionSources().map((s) => ({
    path: s.path,
    text: stripComments(s.text),
  }));
  const namedBy = new Map<string, string[]>();
  for (const s of sources) {
    const firstQuote = s.text.search(QUOTE);
    if (firstQuote < 0) continue;
    const named = new Set<string>();
    for (const m of s.text.matchAll(/\/([^"'`/]+)["'`]/g)) {
      // The regex wants a quote somewhere before the slash, with none
      // between: the nearest one before it, if the file has one there.
      if (m.index > firstQuote) named.add(m[1]);
    }
    for (const name of named) {
      const users = namedBy.get(name);
      if (users) users.push(s.path);
      else namedBy.set(name, [s.path]);
    }
  }

  /**
   * Is this module's specifier referenced by any non-test source file?
   *
   * Comments are stripped first. Without that, a module named in PROSE
   * reads as reachable — `foodTrajectory.ts` was "imported" only by a
   * FoodHeroCard comment explaining how to reinstate it, which made this
   * gate insist the module was live while the symbol-level gate correctly
   * called it dead. The two gates disagreeing is what surfaced it.
   *
   * Same fix the symbol gate already carries; back-ported here because
   * fixing one copy of a bug and not the other is the exact class of
   * mistake ADR-0008 exists for.
   */
  function isReachable(absPath: string): boolean {
    const base = basename(absPath).replace(/\.[cm]?[jt]sx?$/, "");
    // A plain name is answered from the index. It gives the regex's own
    // answer: a quote, no quote after it up to a slash, the name, a quote.
    if (/^[\w-]+$/.test(base)) {
      return (namedBy.get(base) ?? []).some((path) => path !== absPath);
    }
    // A name with a dot in it (`runPoses.data`) keeps the regex, where
    // the dot matches any character: the same answer as before, for the
    // few modules named that way.
    // Match an import/require specifier ending in this basename:
    //   "@/lib/foo"  "./foo"  "../../lib/foo"  require("./lib/foo")
    const spec = new RegExp(`["'\`][^"'\`]*[/]${base}["'\`]`);
    for (const s of sources) {
      if (s.path === absPath) continue;
      if (spec.test(s.text)) return true;
    }
    return false;
  }

  const modules = REACHABILITY_ROOTS.flatMap((r) =>
    walkFiles(resolve(repoRoot, r.dir), r.ext, r.recurse)
  ).filter((p) => !isTestPath(p));

  it("scans a plausible number of domain modules (sanity)", () => {
    expect(modules.length).toBeGreaterThan(100);
  });

  /**
   * Explicit timeout. This walks every domain module in `src/` and, for
   * each, re-scans the consumer tree to decide reachability — so its cost
   * grows with the codebase, not with what a PR touched. It measures ~3s
   * locally against vitest's 5s default, which is not enough headroom on
   * a loaded CI runner: it timed out on #1803, a PR that touched neither
   * this gate nor any module it scans. Timing was compared with and
   * without that PR's changes (3.09s vs 3.30s — noise) to confirm this is
   * a pre-existing margin, not a regression.
   *
   * Raising the ceiling rather than the speed is the deliberate call: the
   * gate is I/O-bound and correct, and a flaky gate gets deleted long
   * before a slow one does. If it ever approaches 30s, make it
   * incremental instead of loosening this again.
   *
   * It did, on 6 December 2026 (21 s alone, timing out on loaded
   * runners), and it was made incremental: `namedBy` above reads every
   * source once. The whole file now runs in under a second, and the
   * ceiling stays where it was.
   */
  it(
    "every domain module is reachable from production, or marked @oracle / @unwired:",
    { timeout: 30_000 },
    () => {
      const orphans: string[] = [];
      for (const abs of modules) {
        if (isReachable(abs)) continue;
        const head = moduleHeader(readFileSync(abs, "utf8"));
        if (ORACLE_RE.test(head) || UNWIRED_RE.test(head)) continue;
        orphans.push(abs.slice(repoRoot.length + 1));
      }
      expect(
        orphans,
        `These modules are imported by NOTHING outside __tests__ — so any test ` +
          `covering them proves nothing about production (the ADR-0008 failure). ` +
          `Either wire them up, DELETE them, or annotate:\n` +
          `  @oracle             — test-only by design, permanently\n` +
          `  @unwired: <reason>  — written ahead of wiring; debt, reason required\n` +
          `Offenders:\n  ${orphans.join("\n  ")}`
      ).toEqual([]);
    }
  );

  it("@unwired always carries a reason (a bare marker is how debt becomes design)", () => {
    const bare: string[] = [];
    for (const abs of modules) {
      const head = moduleHeader(readFileSync(abs, "utf8"));
      if (/@unwired\b/.test(head) && !UNWIRED_RE.test(head)) {
        bare.push(abs.slice(repoRoot.length + 1));
      }
    }
    expect(bare, `@unwired with no reason after the colon`).toEqual([]);
  });

  it("markers stay honest — a module that IS reachable must not claim to be test-only", () => {
    const stale: string[] = [];
    for (const abs of modules) {
      const head = moduleHeader(readFileSync(abs, "utf8"));
      if (!ORACLE_RE.test(head) && !UNWIRED_RE.test(head)) continue;
      if (isReachable(abs)) stale.push(abs.slice(repoRoot.length + 1));
    }
    expect(
      stale,
      `These carry @oracle/@unwired but ARE imported by production code — ` +
        `drop the marker so the gate keeps protecting them`
    ).toEqual([]);
  });
});
