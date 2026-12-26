/**
 * Pure helpers for the 10-field plan-adherence metadata block written
 * on every run document.
 *
 * Phase B1 of the programme → Run reconciliation loop. The metadata
 * answers, for any saved run: "what plan was active, where did the
 * prefill come from, and did the user actually do the planned thing?"
 *
 * Why pure: the same logic runs in three places — RunSetupModal's
 * context strip, Run.tsx's prefill IIFE, and RunSummary's
 * completion-rule gate. Centralising avoids drift and lets each call
 * site be tested in isolation against the same set of edge cases
 * (rest-day, completed-day, missing template, race-prep elapsed,
 * URL override, etc.).
 *
 * No React, no hooks, no Firestore imports — the inputs are plain
 * data: profile snapshot, programState (or its absence), URL params.
 */

import { intervalRestSeconds, plannedRepeatPace } from "./intervalRest";
import { RUN_TEMPLATES, type RunTemplate } from "./workoutTemplates";
import { localDateString } from "./dateHelpers";
import type { DistanceUnit } from "./distanceUnits";
import { runSessionName } from "./runLabels";
import { resolveSessionPaces, type PaceTable } from "./runPaces";
import {
  racePaceWork,
  resolveRaceEnrichment,
  type RaceEnrichment,
  type RacePaceWork,
  type RaceTarget,
} from "./racePace";
import {
  segmentsFromEasy,
  segmentsFromEasyWithPickUps,
  segmentsFromEasyWithStrides,
  segmentsFromIntervals,
  segmentsFromLongWithRacePaceBlocks,
  segmentsFromProgression,
  segmentsFromRunWalk,
  segmentsFromTempo,
  segmentsFromTimeTrial,
  type SessionSegment,
} from "./runSegments";
import type { ScheduledRunDay, RunPlan } from "@/features/program/runScheduler";
import {
  getScheduledRunStatus,
  isScheduledRunStartable,
  isScheduledRunTerminal,
} from "./scheduledRunStatus";

// ─── Field types ─────────────────────────────────────────────────────

/** A saved run's snapshot of `profile.runMode`. `starter`: Run9's starter
 *  goal, whose planned days are matched as any plan's are. A run saved
 *  under the retired "structured" mode (App1 Q25) keeps it as history;
 *  its readers ask only whether a run was race prep. */
export type PlanMode =
  | "freeform"
  | "race_prep"
  | "starter"
  /** Run24 (3): a plan with no race date (`runModeWithPlan`). */
  | "rolling";

export type PlanSource =
  "today_plan" | "url_template" | "manual" | "rest_day" | "completed_day";

/**
 * 10 fields written on every run doc. See the Phase B1 brief for the
 * exact semantics; the short version is in the field comments.
 *
 * Five fields are nullable:
 *   - plannedRunDayIndex (no plan day to point at)
 *   - plannedTemplateId  (no plan template to compare against)
 *   - plannedTemplateType
 *   - actualTemplateId   (user didn't start from any template)
 *   - matchedPlanExact   (no plan to match)
 *   - matchedPlanType    (no plan to match)
 *   - planWeekIndex      (no plan)
 *   - planTotalWeeks     (no plan)
 *
 * Two booleans are always set:
 *   - offPlan (computed via the offPlan rule)
 *
 * Two enums are always set:
 *   - planMode (snapshot from profile.runMode, defaulting to 'freeform')
 *   - planSource
 */
export interface RunPlanMetadata {
  planMode: PlanMode;
  planSource: PlanSource;
  plannedRunDayIndex: number | null;
  plannedTemplateId: string | null;
  plannedTemplateType: string | null;
  actualTemplateId: string | null;
  matchedPlanExact: boolean | null;
  matchedPlanType: boolean | null;
  offPlan: boolean;
  planWeekIndex: number | null;
  planTotalWeeks: number | null;
  /**
   * P0-6: the id of the ScheduledRunDay this run is fulfilling, if
   * any. Set when the user starts a run via `?scheduledRunId=` (the
   * canonical route) or when the prefill resolved to today's planned
   * run and that runDay had an id. Used by RunSummary to complete
   * the EXACT run day on save instead of "today's runDay by index",
   * which would alias when a user opens a missed-day run from a
   * past week.
   *
   * Nullable — freeform runs, URL-template-only runs, and legacy
   * runDays without v2 ids all leave it null.
   */
  scheduledRunId: string | null;
}

/**
 * Prefill payload — the activity-config fields the prefill decision
 * resolves to. Run.tsx merges these into the existing savedPreferences
 * before passing to RunSetupModal.
 *
 * `activityType` / `target` / `intervals` map to the same fields on
 * RunConfig; nothing else needs to flow. Pace prefill happens via
 * `target` when the template specifies `targetPace`.
 */
export interface RunPlanPrefill {
  activityType?: string;
  target?: { type: "none" | "distance" | "time" | "pace"; value?: number };
  intervals?: {
    reps: number;
    workDistance?: number;
    workDuration?: number;
    /** Adaptive Paces: personalized interval work pace (sec/km), resolved from
     *  the user's fitness when available. Undefined → PaceZoneBar falls back. */
    workPace?: number;
    restDuration: number;
    warmupDuration?: number;
    cooldownDuration?: number;
  };
  /** STRUCT-SESS-01: the session's canonical structure (runSegments.ts).
   *  Absent = unstructured (plain easy/long/race). */
  segments?: SessionSegment[];
}

// ─── Default / freeform shape ───────────────────────────────────────

/**
 * The template a run was, as the saved-run reader reads it (`savedRuns.ts`):
 * the one it was started from, else the plan's. A run started as something
 * else on a planned day keeps the plan's, as its saved document will.
 */
export function runTemplateIdOf(
  metadata:
    | Pick<RunPlanMetadata, "actualTemplateId" | "plannedTemplateId">
    | null
    | undefined
): string | undefined {
  return metadata?.actualTemplateId ?? metadata?.plannedTemplateId ?? undefined;
}

/**
 * What the Lock Screen calls a run in progress (Wid2): the session it was
 * started as ("Easy 30", "20 Min Tempo at race pace"), else its type's
 * name ("Tempo run", "Free run").
 *
 * The session is `actualTemplateId` alone, not `runTemplateIdOf`: a run
 * started as another type on a planned day is saved against the plan's
 * template, but it is not that session, and the setup's own Start button
 * stops naming it the moment the type changes. The race-pace work belongs
 * to the launch's session, so it is named only while the run is that one.
 */
export function runInProgressName(input: {
  metadata: Pick<RunPlanMetadata, "actualTemplateId"> | null | undefined;
  /** The session the launch card offered, and its race-pace work. */
  launch: {
    templateId: string | null | undefined;
    racePace: RacePaceWork | null | undefined;
  };
  unit: DistanceUnit;
  /** The run type's name, from the setup's list. */
  typeName: string | undefined;
}): string {
  const id = input.metadata?.actualTemplateId ?? null;
  const template = id ? RUN_TEMPLATES.find((t) => t.id === id) : undefined;
  return runSessionName(
    template,
    id !== null && id === input.launch.templateId
      ? input.launch.racePace
      : null,
    input.unit,
    input.typeName ?? "Run"
  );
}

/**
 * The metadata we write for a run that has no programme context —
 * either the user is on `freeform` runMode, or they started a run
 * via the manual path with no URL override and no programme plan.
 *
 * `planMode` reflects the profile snapshot, not a hardcoded freeform.
 * A race_prep user with an elapsed plan still gets `planMode:
 * 'race_prep'` for analytics continuity (the brief is explicit
 * about this).
 */
export function freeformPlanMetadata(planMode: PlanMode): RunPlanMetadata {
  return {
    planMode,
    planSource: "manual",
    plannedRunDayIndex: null,
    plannedTemplateId: null,
    plannedTemplateType: null,
    actualTemplateId: null,
    matchedPlanExact: null,
    matchedPlanType: null,
    offPlan: false,
    planWeekIndex: null,
    planTotalWeeks: null,
    scheduledRunId: null,
  };
}

// ─── Adherence label (Run8-Vocab) ───────────────────────────────────
//
// Three-state classification for the RunSummary adherence chip.
// Locked decision in `.claude/plans/programme-run-followups.md` row
// `Run8-Vocab`; full plan in `/root/.claude/plans/gentle-giggling-creek.md`.
//
//   Planned = matchedPlanExact === true
//             Run matched the planned template exactly (same id +
//             same parameters). "Planned" is descriptive, not
//             grading — avoids "Exact" reading as a school grade.
//   Custom  = planned slot matched but params changed
//             (matchedPlanExact === false && offPlan === false).
//             Pairs with PR-setup's "Customise" disclosure verb so
//             the verb at the start of the journey matches the noun
//             at the end.
//   Extra   = no planned slot for this day
//             (offPlan === true). Positive framing that rewards
//             bonus effort instead of flagging "Off-plan" as
//             deviation.
//
// Returns null when there's no plan context (freeform users, legacy
// runs without planMetadata, or pre-planMetadata era saves). Callers
// render the chip only when the label is non-null.

export type AdherenceLabel = "Planned" | "Custom" | "Extra";

export function getAdherenceLabel(
  planMetadata: RunPlanMetadata | null | undefined
): AdherenceLabel | null {
  if (!planMetadata) return null;
  if (planMetadata.offPlan === true) return "Extra";
  // matchedPlanExact === null means no plan to match (freeform).
  // No chip — the run has no plan context to grade against.
  if (planMetadata.matchedPlanExact === null) return null;
  return planMetadata.matchedPlanExact ? "Planned" : "Custom";
}

// ─── Inputs ─────────────────────────────────────────────────────────

export interface ComputePlanInputs {
  /** The reader's display unit — reaches only the segment labels + cues. */
  displayUnit: DistanceUnit;
  /**
   * Snapshot of `profile.runMode` at Start. Drives the planMode
   * field. When undefined, falls back to 'freeform'.
   */
  profileRunMode: PlanMode | undefined;
  /**
   * Today's dayIndex (0=Sun … 6=Sat). Caller is responsible for
   * passing `new Date().getDay()` — accepted as a parameter so
   * tests can pin "today" deterministically.
   */
  todayDayIndex: number;
  /** Local date from the Run screen. A migrated prior-Sunday run can share
   *  today's weekday while belonging to a different calendar date. */
  todayDate?: string;
  /**
   * Run-plan summary from programState. Undefined for freeform users
   * or when programme hasn't loaded.
   */
  runPlan: RunPlan | undefined;
  /**
   * Scheduled run days from programState. Undefined for freeform.
   */
  runDays: ScheduledRunDay[] | undefined;
  /**
   * Adaptive Paces — the user's derived pace table (from
   * `paceTableFromFitness(profile.runFitness)`). When present, a
   * prescribed pace session resolves its target to the user's personalized
   * pace; when null/undefined the template's hardcoded pace is used (current
   * behaviour, fully non-breaking). See docs/adaptive-paces-design.md.
   */
  paceTable?: PaceTable | null;
  /**
   * `?template=` URL param value, if present.
   */
  urlTemplateId: string | null;
  /**
   * `?type=` URL param value, if present and no `?template=`.
   */
  urlType: string | null;
  /**
   * A2 — the user's race goal WITH a target time (`RaceTarget`, read
   * from the profile by `raceTargetFromProfile`). When present (and the
   * plan is race-prep, half/marathon, in the right phase), the prefill
   * turns the goal time into training: race-pace blocks closing
   * build-phase long runs, and tempo sessions run at goal pace through
   * build + taper. Absent / no targetTimeS → the pre-A2 prefill, unchanged.
   */
  raceTarget?: RaceTarget | null;
  /**
   * P0-6: `?scheduledRunId=` URL param value, if present. When set,
   * we look up THAT runDay by id instead of inferring from
   * todayDayIndex — this is the canonical entry path from Programme
   * UI (RunCTACard, Week tab session card, missed-day pickup).
   * Falls through to the todayDayIndex path when null or when the
   * id doesn't resolve.
   */
  urlScheduledRunId?: string | null;
}

// ─── Pure decision function ─────────────────────────────────────────

/**
 * The single source of truth for the prefill decision. Returns the
 * metadata block to write AND any activity-config prefill to apply.
 *
 * Order of precedence (from the Phase B1 brief):
 *   1. ?template= wins over everything (URL is explicit)
 *   2. ?type= wins over programme (but loses to ?template=)
 *   3. Programme today_plan / completed_day / rest_day
 *   4. Default freeform (manual)
 *
 * The actualTemplateId in the returned metadata reflects what the
 * prefill resolved to AT THIS POINT. The user can later change
 * activityType via the chooser; `finalisePlanMetadata` (below) is
 * called at Start to recompute the dependent fields based on the
 * user's final config.
 */
export function computePlanMetadata(inputs: ComputePlanInputs): {
  metadata: RunPlanMetadata;
  prefill: RunPlanPrefill;
} {
  const planMode: PlanMode = inputs.profileRunMode ?? "freeform";
  const planWeekIndex = inputs.runPlan?.currentWeek ?? null;
  const planTotalWeeks = inputs.runPlan?.totalWeeks ?? null;
  // A2: resolved once; both templateToPrefill call sites receive it so a
  // URL-launched planned template enriches the same as the today_plan path.
  const race = resolveRaceEnrichment(
    planMode,
    inputs.raceTarget,
    inputs.runPlan
  );

  // P0-6: when `?scheduledRunId=<id>` is on the URL, it pins WHICH
  // runDay we treat as the planned context — even if the id refers
  // to a non-today day (missed-day pickup) or a completed day
  // (auditing a previously-completed slot). Falls through to the
  // historical "find today's incomplete runDay" path when the URL
  // param is absent or doesn't resolve.
  function findRunDayByUrlId(): ScheduledRunDay | null {
    if (!inputs.urlScheduledRunId || !inputs.runDays) return null;
    return (
      inputs.runDays.find((d) => d.id === inputs.urlScheduledRunId) ?? null
    );
  }
  function findTodayIncompleteRunDay(): ScheduledRunDay | null {
    // PR-0b-iii: status-aware "pickable" check via the central
    // helper. Pre-PR-0b-iii used `!d.completed` which surfaced
    // skipped runs (which have completed=false) as startable.
    // Now only `planned` qualifies — skipped, race_no_show, and
    // race_completed_unlinked all refuse.
    return (
      inputs.runDays?.find(
        (d) => isToday(d) && isScheduledRunStartable(getScheduledRunStatus(d))
      ) ?? null
    );
  }
  function isToday(day: ScheduledRunDay): boolean {
    return inputs.todayDate && day.date
      ? day.date === inputs.todayDate
      : day.dayIndex === inputs.todayDayIndex;
  }
  // The resolved-day candidate used by branches (1), (2), and (3b).
  // The completed-day branch (3a) and rest-day branch (3c) keep
  // their existing today-only logic because pinning a non-today
  // runDay via URL doesn't make either branch fire.
  const resolvedPlannedDay = findRunDayByUrlId() ?? findTodayIncompleteRunDay();

  // ── 1. ?template= wins absolutely ─────────────────────────────────
  if (inputs.urlTemplateId) {
    const tmpl = RUN_TEMPLATES.find((t) => t.id === inputs.urlTemplateId);
    if (!tmpl) {
      // Missing URL template — no prefill, fall through to default.
      // Logged at the call site (Run.tsx) since logging is impure.
      return {
        metadata: freeformPlanMetadata(planMode),
        prefill: {},
      };
    }
    // Even if today has a planned run, URL wins for the prefill source.
    // But we still expose the programme's planned-day metadata so the
    // doc captures "user overrode their plan with a URL template".
    const plannedTemplate = resolvedPlannedDay
      ? resolvePlannedTemplate(resolvedPlannedDay)
      : null;
    const matchedPlanExact = plannedTemplate
      ? tmpl.id === plannedTemplate.id
      : null;
    const matchedPlanType = plannedTemplate
      ? tmpl.type === plannedTemplate.type
      : null;
    return {
      metadata: {
        planMode,
        planSource: "url_template",
        plannedRunDayIndex: resolvedPlannedDay
          ? resolvedPlannedDay.dayIndex
          : null,
        plannedTemplateId: plannedTemplate?.id ?? null,
        plannedTemplateType: plannedTemplate?.type ?? null,
        actualTemplateId: tmpl.id,
        matchedPlanExact,
        matchedPlanType,
        offPlan: computeOffPlan({
          planMode,
          planSource: "url_template",
          matchedPlanExact,
        }),
        planWeekIndex,
        planTotalWeeks,
        scheduledRunId: resolvedPlannedDay?.id ?? null,
      },
      prefill: templateToPrefill(
        tmpl,
        inputs.displayUnit,
        inputs.paceTable,
        race,
        cueSeed(resolvedPlannedDay?.id ?? tmpl.id, planWeekIndex)
      ),
    };
  }

  // ── 2. ?type= wins over programme (but loses to ?template=) ───────
  if (inputs.urlType) {
    // ?type= doesn't pin a specific template, so actualTemplateId
    // stays null. We still surface programme context if a plan
    // applies today.
    const plannedTemplate = resolvedPlannedDay
      ? resolvePlannedTemplate(resolvedPlannedDay)
      : null;
    return {
      metadata: {
        planMode,
        planSource: "url_template",
        plannedRunDayIndex: resolvedPlannedDay
          ? resolvedPlannedDay.dayIndex
          : null,
        plannedTemplateId: plannedTemplate?.id ?? null,
        plannedTemplateType: plannedTemplate?.type ?? null,
        actualTemplateId: null,
        matchedPlanExact: plannedTemplate ? false : null,
        matchedPlanType: plannedTemplate
          ? inputs.urlType === plannedTemplate.type
          : null,
        offPlan: computeOffPlan({
          planMode,
          planSource: "url_template",
          matchedPlanExact: plannedTemplate ? false : null,
        }),
        planWeekIndex,
        planTotalWeeks,
        scheduledRunId: resolvedPlannedDay?.id ?? null,
      },
      prefill: { activityType: inputs.urlType },
    };
  }

  // ── 3. Programme branches ─────────────────────────────────────────
  if (planMode !== "freeform" && inputs.runDays) {
    // Race-prep elapsed? Fall back to freeform-style prefill but
    // still snapshot planMode for analytics.
    if (planMode === "race_prep" && isRacePlanElapsed(inputs.runPlan)) {
      return {
        metadata: freeformPlanMetadata(planMode),
        prefill: {},
      };
    }

    // P0-6: when ?scheduledRunId resolved, treat the URL-pinned day
    // as the candidate. Otherwise fall back to today's day for the
    // completed_day branch — that's a "today is done but user opened
    // Run again" path and doesn't take URL pins (the URL-pinned id
    // would have routed through 3b above already).
    const todayDay =
      resolvedPlannedDay && inputs.urlScheduledRunId
        ? resolvedPlannedDay
        : (inputs.runDays.find(isToday) ?? null);

    // PR-0b-iii: branch via the central status helper. Pre-
    // PR-0b-iii these branches read `todayDay.completed` which
    // missed skipped runs (treated them as 3b incomplete-day,
    // surfacing them as startable). Now any terminal status
    // (completed_*, skipped, race_no_show) lands in 3a.
    const todayStatus = todayDay ? getScheduledRunStatus(todayDay) : null;

    // 3a. Today's slot is terminal — extra-run state.
    if (todayDay && todayStatus && isScheduledRunTerminal(todayStatus)) {
      return {
        metadata: {
          planMode,
          planSource: "completed_day",
          plannedRunDayIndex: todayDay.dayIndex,
          plannedTemplateId: null,
          plannedTemplateType: null,
          actualTemplateId: null,
          matchedPlanExact: null,
          matchedPlanType: null,
          offPlan: true,
          planWeekIndex,
          planTotalWeeks,
          scheduledRunId: todayDay.id ?? null,
        },
        prefill: {},
      };
    }

    // 3b. Today has a planned run — prefill from it.
    // race_completed_unlinked falls through to 3c rest_day:
    // the user can't start a fresh run against a pending-link
    // slot. (The race run was logged separately; a future
    // reconciliation UI links it, not a re-attempt here.)
    if (todayDay && todayStatus && isScheduledRunStartable(todayStatus)) {
      const plannedTemplate = resolvePlannedTemplate(todayDay);
      if (!plannedTemplate) {
        // Missing template ID — caller logs, no prefill.
        return {
          metadata: {
            ...freeformPlanMetadata(planMode),
            scheduledRunId: todayDay.id ?? null,
          },
          prefill: {},
        };
      }
      return {
        metadata: {
          planMode,
          planSource: "today_plan",
          plannedRunDayIndex: todayDay.dayIndex,
          plannedTemplateId: plannedTemplate.id,
          plannedTemplateType: plannedTemplate.type,
          actualTemplateId: plannedTemplate.id,
          matchedPlanExact: true,
          matchedPlanType: true,
          offPlan: false,
          planWeekIndex,
          planTotalWeeks,
          scheduledRunId: todayDay.id ?? null,
        },
        prefill: templateToPrefill(
          plannedTemplate,
          inputs.displayUnit,
          inputs.paceTable,
          race,
          cueSeed(todayDay.id ?? plannedTemplate.id, planWeekIndex)
        ),
      };
    }

    // 3c. Rest day — no matching runDay for today.
    return {
      metadata: {
        planMode,
        planSource: "rest_day",
        plannedRunDayIndex: null,
        plannedTemplateId: null,
        plannedTemplateType: null,
        actualTemplateId: null,
        matchedPlanExact: null,
        matchedPlanType: null,
        offPlan: true,
        planWeekIndex,
        planTotalWeeks,
        scheduledRunId: null,
      },
      prefill: {},
    };
  }

  // ── 4. Default — freeform or missing programme data ────────────────
  return {
    metadata: freeformPlanMetadata(planMode),
    prefill: {},
  };
}

// ─── Start-time finalisation ────────────────────────────────────────

/**
 * Called from Run.tsx `handleStart` with the user's final config.
 * Recomputes the four fields that depend on the user's actual choice:
 *   - actualTemplateId
 *   - matchedPlanExact
 *   - matchedPlanType
 *   - offPlan
 *
 * The five other fields (planMode, planSource, plannedRunDayIndex,
 * plannedTemplateId, plannedTemplateType, planWeekIndex,
 * planTotalWeeks) are decided at prefill time and don't move.
 *
 * Logic:
 *   - If the user kept the prefilled activityType AND no template
 *     change happened, actualTemplateId stays as the prefill.
 *   - If the user changed activityType via the chooser,
 *     actualTemplateId becomes null. matchedPlanExact / matchedPlanType
 *     recompute against `null` actualTemplateId, which means false
 *     when a plan exists, null when no plan exists.
 */
export function finalisePlanMetadata(
  metadata: RunPlanMetadata,
  actualActivityType: string
): RunPlanMetadata {
  // Look up what the prefill's template type was. If the user's final
  // activityType differs from the prefilled plannedTemplateType (when
  // a plan exists) OR from the actualTemplateId's template type
  // (when only URL applied), they've diverged.
  const prefillType = metadata.actualTemplateId
    ? RUN_TEMPLATES.find((t) => t.id === metadata.actualTemplateId)?.type
    : null;

  const userDiverged =
    prefillType !== null &&
    prefillType !== undefined &&
    actualActivityType !== prefillType;

  const actualTemplateId = userDiverged ? null : metadata.actualTemplateId;

  // matchedPlanExact / matchedPlanType only apply when a plan exists.
  let matchedPlanExact: boolean | null = metadata.matchedPlanExact;
  let matchedPlanType: boolean | null = metadata.matchedPlanType;

  if (metadata.plannedTemplateId !== null) {
    matchedPlanExact = actualTemplateId === metadata.plannedTemplateId;
    if (metadata.plannedTemplateType !== null) {
      matchedPlanType = actualActivityType === metadata.plannedTemplateType;
    }
  } else {
    // No plan today (freeform / rest_day / completed_day) — both
    // match fields stay null.
    matchedPlanExact = null;
    matchedPlanType = null;
  }

  const offPlan = computeOffPlan({
    planMode: metadata.planMode,
    planSource: metadata.planSource,
    matchedPlanExact,
  });

  return {
    ...metadata,
    actualTemplateId,
    matchedPlanExact,
    matchedPlanType,
    offPlan,
  };
}

// ─── offPlan rule (centralised) ─────────────────────────────────────

/**
 * The offPlan derivation, taken verbatim from the Phase B1 brief:
 *
 *   True iff:
 *     planMode !== 'freeform' AND
 *     (
 *       planSource === 'rest_day' OR
 *       planSource === 'completed_day' OR
 *       matchedPlanExact === false
 *     )
 *
 * Centralised so analytics queries can re-derive without depending
 * on the stored boolean (the stored boolean is denormalisation
 * convenience for query simplicity).
 */
function computeOffPlan(args: {
  planMode: PlanMode;
  planSource: PlanSource;
  matchedPlanExact: boolean | null;
}): boolean {
  if (args.planMode === "freeform") return false;
  return (
    args.planSource === "rest_day" ||
    args.planSource === "completed_day" ||
    args.matchedPlanExact === false
  );
}

// ─── Internal helpers ────────────────────────────────────────────────

function resolvePlannedTemplate(day: ScheduledRunDay): RunTemplate | null {
  // userOverride takes precedence over the scheduled templateId.
  // RunCTACard.tsx:21 uses the same resolution.
  const resolvedId = day.userOverride ?? day.templateId;
  return RUN_TEMPLATES.find((t) => t.id === resolvedId) ?? null;
}

function isRacePlanElapsed(runPlan: RunPlan | undefined): boolean {
  if (!runPlan) return false;
  if (runPlan.mode !== "race_prep") return false;
  if (
    typeof runPlan.currentWeek === "number" &&
    typeof runPlan.totalWeeks === "number" &&
    runPlan.currentWeek >= runPlan.totalWeeks
  ) {
    return true;
  }
  if (runPlan.raceGoal?.targetDate) {
    // Compare LOCAL date strings — the plan is elapsed only AFTER race day, not
    // during it. `new Date("YYYY-MM-DD")` parses as UTC midnight, so comparing
    // to Date.now() marked the plan elapsed partway through race day for
    // non-UTC users, dropping the race template to a freeform prefill on race
    // day itself. String compare of YYYY-MM-DD is timezone-safe.
    if (localDateString() > runPlan.raceGoal.targetDate) {
      return true;
    }
  }
  return false;
}

/** Deterministic cue-rotation seed from run identity. The builders'
 *  variation pools rotate on it, so the same session on a DIFFERENT day
 *  (or plan week) opens with different lines while staying reproducible
 *  for tests — no clock, no Math.random (the runCueCopy contract). */
function cueSeed(id: string, weekIndex: number | null): number {
  const key = `${id}:${weekIndex ?? 0}`;
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 9973;
  return h;
}

/** The minutes a run is set for when nothing else measures it: its own
 *  timed prescription, or for a plain easy run (no distance, no strides) its
 *  length. An easy run has no pace target to displace; the strides session's
 *  segments carry its minutes between them. */
function timedMinutes(tmpl: RunTemplate): number | undefined {
  if (tmpl.config.targetDurationMinutes)
    return tmpl.config.targetDurationMinutes;
  if (
    tmpl.type === "easy" &&
    !tmpl.config.targetDistanceKm &&
    !tmpl.config.strides &&
    !tmpl.config.pickUps
  ) {
    return tmpl.estimatedDuration;
  }
  return undefined;
}

/**
 * A planned session's steps, as the run screen would play them if it opened
 * now, for the run's own page to draw before it starts (`runSessionPlan`).
 * Empty for a run with no steps: a long run by distance, or a race. `race`
 * is `resolveRaceEnrichment`'s, the launch's own.
 */
export function plannedSessionSegments(
  tmpl: RunTemplate,
  unit: DistanceUnit,
  paceTable: PaceTable | null,
  race: RaceEnrichment | null
): SessionSegment[] {
  return templateToPrefill(tmpl, unit, paceTable, race).segments ?? [];
}

function templateToPrefill(
  tmpl: RunTemplate,
  /* Segment LABELS and spoken CUES are authored here, so plan generation
     needs the reader's unit even though nothing else about the plan does.
     The alternative — segments carrying numbers and formatting at render —
     is the better shape, but it changes the SessionSegment contract and
     every consumer; this keeps the unit honest without that. */
  unit: DistanceUnit,
  paceTable?: PaceTable | null,
  race?: RaceEnrichment | null,
  seed: number = 0
): RunPlanPrefill {
  const prefill: RunPlanPrefill = { activityType: tmpl.type };
  const minutes = timedMinutes(tmpl);
  // A2: a tempo at the goal pace through build and taper, and the pace of
  // a long run's race-pace blocks. `racePaceWork` (racePace.ts) is the gate
  // the plan's surfaces read too, so a run named for its race pace has it.
  const work = racePaceWork(tmpl, race);
  const tempoAtGoal = work?.kind === "tempo" ? work : null;
  const raceBlocks = work?.kind === "blocks" ? work : null;
  if (tmpl.config.targetDistanceKm) {
    // RUN_TEMPLATES authoring uses kilometres (friendlier for
    // editing templates), but RunConfig.target.value is metres
    // per the canonical contract documented on the RunConfig
    // type in `src/components/run/RunSetupModal.tsx`. Convert
    // here so the contract holds end-to-end — RunSetupModal
    // renders `value / 1000`, Run.tsx audio cues read metres
    // directly, no scattered multipliers.
    prefill.target = {
      type: "distance",
      value: tmpl.config.targetDistanceKm * 1000,
    };
  } else if (minutes) {
    // A timed run owns its target. An estimated duration alone must not
    // displace a tempo's personalized pace, so only an easy run falls back
    // to its length (`timedMinutes`).
    prefill.target = { type: "time", value: minutes * 60 };
  } else if (tmpl.config.targetPace || paceTable) {
    // Adaptive Paces: resolve the prescribed pace from the user's fitness
    // (e.g. tempo → personalized threshold pace) when a pace table is
    // available; otherwise a template's own fixed pace, where it has one.
    // The tempo templates have none: with no pace to prescribe, a tempo
    // carries its effort, not a pace (Run20). (Interval work-pace + race
    // pace flow through their own fields.)
    const resolved = resolveSessionPaces(tmpl.type, paceTable ?? null, {
      fallbackPace: tmpl.config.targetPace,
    });
    if (resolved.targetPace) {
      prefill.target = { type: "pace", value: resolved.targetPace };
    }
  }
  if (tmpl.config.intervals) {
    // Adaptive Paces: personalize the interval work pace (VO₂max) from the
    // user's fitness; falls through to undefined (PaceZoneBar's own fallback)
    // when there's no benchmark. Run24 (5): repeats at repetition pace or a
    // race's take theirs from it, and repeats by feel none
    // (`plannedRepeatPace`).
    const workPace = plannedRepeatPace(
      tmpl,
      resolveSessionPaces("intervals", paceTable ?? null).workPace
    );
    // Deep dive D15: with the rep pace known, the rest is a share of the
    // rep's own time (`intervalRestSeconds`).
    prefill.intervals = workPace
      ? {
          ...tmpl.config.intervals,
          workPace,
          restDuration: intervalRestSeconds(
            tmpl.config.intervals,
            workPace,
            tmpl.config.repeatsAt
          ),
        }
      : tmpl.config.intervals;
  }
  // A2: a goal-pace tempo overrides the benchmark-derived threshold —
  // during build/taper the session's job is race rhythm, and the goal
  // pace needs no benchmark at all (it works for un-benchmarked users
  // the fitness path can't serve).
  if (tempoAtGoal) {
    prefill.target = {
      type: "pace",
      value: Math.round(tempoAtGoal.goalPaceS),
    };
  }
  // STRUCT-SESS-01: canonical segments ride the same prefill. Intervals
  // derive from the (personalized) interval config; tempo from the promoted
  // structure with the resolved target pace; strides from the easy variant.
  // A2 adds the build-phase long run closing at goal race pace.
  if (tmpl.config.timeTrial) {
    // Run24 (4): no pace on a time trial; the run is how it is found.
    delete prefill.target;
    prefill.segments = segmentsFromTimeTrial(tmpl.config.timeTrial, seed);
  } else if (prefill.intervals) {
    prefill.segments = segmentsFromIntervals(prefill.intervals, unit, seed, {
      repeatsAt: tmpl.config.repeatsAt,
      uphill: tmpl.config.uphill,
      steadyClimbs: tmpl.config.steadyClimbs,
      downhill: tmpl.config.downhill,
    });
  } else if (tmpl.config.progression) {
    // Run24 (5): the finish at the threshold pace a benchmark gives.
    prefill.segments = segmentsFromProgression(
      tmpl.config.progression,
      unit,
      prefill.target?.type === "pace" ? prefill.target.value : undefined
    );
  } else if (tmpl.config.tempo) {
    prefill.segments = segmentsFromTempo(
      tmpl.config.tempo,
      unit,
      prefill.target?.type === "pace" ? prefill.target.value : undefined,
      tempoAtGoal
        ? { atGoalPace: true, marathonBand: tempoAtGoal.source === "band" }
        : undefined,
      seed
    );
  } else if (tmpl.config.strides) {
    prefill.segments = segmentsFromEasyWithStrides(
      tmpl.estimatedDuration,
      tmpl.config.strides
    );
  } else if (tmpl.config.pickUps) {
    // Run24 (8): pick-ups by feel, no pace anywhere in them.
    prefill.segments = segmentsFromEasyWithPickUps(
      tmpl.estimatedDuration,
      tmpl.config.pickUps
    );
  } else if (tmpl.config.runWalk) {
    // Run20 (5): a timed target (above) and no pace anywhere in it.
    prefill.segments = segmentsFromRunWalk(tmpl.config.runWalk);
  } else if (tmpl.type === "easy" && minutes) {
    // Use the same pause-corrected player, remaining-time display and finish
    // cue as every structured session. A completed target never auto-saves.
    prefill.segments = segmentsFromEasy(minutes);
  } else if (tmpl.config.racePaceBlocks && tmpl.config.targetDistanceKm) {
    // Run24 (5): the blocks at the race's pace where the plan has one,
    // else by effort.
    prefill.segments = segmentsFromLongWithRacePaceBlocks(
      tmpl.config.targetDistanceKm,
      tmpl.config.racePaceBlocks,
      unit,
      raceBlocks
        ? {
            goalPaceS: raceBlocks.goalPaceS,
            marathonBand: raceBlocks.source === "band",
          }
        : null
    );
  }
  return prefill;
}
