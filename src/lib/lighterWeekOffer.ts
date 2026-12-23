/**
 * Whether Train offers a lighter week, and the words for why (whole-app
 * grill Q11, 13 November 2026): "one lighter-week decision for both
 * sports, its words matching the trigger that fired".
 *
 * The engine decides (`deloadRecommended`, from `shouldRecommendDeload`
 * on the server), and it already asks the question of the sport a week
 * was trained in (`deloadLoadScore`, LIFT-EV-10). Two things stood
 * between that answer and the person:
 *
 *   - the offer counted only when running carried the week
 *     (`loadFromRunning`, Lift4 (9): "no early offer" for lifting, "its
 *     running half waits for the running grill"), so a lifting-only week
 *     the engine flagged was never offered one;
 *   - the banner said "Your running load has been high, with signs of
 *     reduced recovery" whichever of the engine's three reasons fired,
 *     and whichever sport carried the week.
 *
 * So this is the one decision for lifting, running and both: the engine's
 * recommendation, while a lighter week can be taken (`lighterWeekAllowed`:
 * one at a time, never two in a row, not in a first week back) and never
 * on top of a race's taper or race week (P1d pin 2). With it come the
 * words for the reason that fired, in the sport that carried the week.
 * A lighter week halves the sets and shortens each run left (the server's
 * `applyDeloadWeek`), so one offer covers both sports.
 *
 * It is also read against the plan (audit, 23 December 2026). The engine
 * compares a week with the usual week, and a week can be over that and
 * still have missed most of its plan: 2 of 6 lifts and two runs of the
 * person's own were told to ease off, by halving the sets. So an offer
 * stands on a sport over its usual week that the plan holds, and that did
 * more than half of what the plan asked; with neither sport over, on more
 * than half of the whole plan. `easeOffFits` is the weekly review's half
 * of it.
 *
 * The two reasons are the engine's own branches, found by asking
 * `shouldRecommendDeload` (the client's pinned copy of the server's) one
 * branch at a time with the other held off, in the engine's order:
 *
 *   recovery   the week's reading 80 or more with recovery under 45
 *   sustained  85 or more two weeks running, not three
 *
 * A third, "slipping" (70 or more while the plan's targets were missed),
 * went with the engine's branch on 28 November 2026 (Eng1 call 7,
 * LIFT-EV-09): food logging is no reason to deload.
 *
 * The thresholds are never copied here. The reading is `deloadIndex`, the
 * figure the engine asks in, falling back to the score on a document from
 * before it was stored, as the engine's own `priorDeloadIndex` does. The
 * weeks before come from the weekly series, which picks the newest
 * document of each seven-day slot where the engine reads the document
 * exactly 7 and 14 days back, so the sustained branch can read a
 * neighbouring day: for the words only, never for whether to offer.
 * When no branch can be reproduced from what the phone holds (an older
 * document without its sub-scores), the words fall back to the week
 * itself against the usual week.
 *
 * Pure: no React, no clock, no storage.
 */
import type { RaceDistance } from "@/features/program/programTypes";
import { isCurrentWeekInRaceWindDown } from "@/features/program/runPlanTiming";
import { shouldRecommendDeload } from "./performanceEngine";
import { resolveDeloadRecommended } from "./performanceDocFields";

export type LighterWeekTrigger = "recovery" | "sustained";

/** The parts of a performance document the decision reads. Structural,
 *  so a normalised `PerformanceWeekDoc` passes as it comes. */
export interface LighterWeekDoc {
  performanceIndex?: number;
  deloadIndex?: number;
  deloadRecommended?: boolean;
  flags?: { deloadRecommended?: boolean };
  signals?: { deloadFlag?: boolean };
  breakdown?: {
    liftLoadScore?: number;
    runLoadScore?: number;
    recoveryScore?: number;
  };
  aggregates?: {
    liftSessions?: number;
    circuitSessions?: number;
    liftTonnage?: number;
    runSessions?: number;
    runKm?: number;
  };
  baseline?: { liftTonnage?: number; runKm?: number; weeksUsed?: number };
}

export interface LighterWeekOffer {
  /** The engine's reason, or null when the phone cannot tell which. */
  trigger: LighterWeekTrigger | null;
  /** Why, on its own: the weekly review says what a lighter week does in
   *  its own words (`reviewWeekOffers`). */
  why: string;
  /** The banner's sentences: why, then what a lighter week does. */
  reason: string;
}

/** A score the engine holds on its 0 to 100 scale, or "no reason" when
 *  absent, so a missing sub-score never reproduces a branch. */
const CLEAR = 100;

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** The figure the deload question is asked in (`priorDeloadIndex`). */
function reading(doc: LighterWeekDoc | null | undefined): number | undefined {
  return num(doc?.deloadIndex) ?? num(doc?.performanceIndex);
}

/**
 * Which of the engine's two reasons fired for this week, or null when
 * neither can be reproduced from the documents the phone holds.
 */
export function lighterWeekTrigger(
  week: LighterWeekDoc,
  previous: LighterWeekDoc | null,
  before: LighterWeekDoc | null
): LighterWeekTrigger | null {
  const now = reading(week);
  if (now === undefined) return null;
  const recovery = num(week.breakdown?.recoveryScore) ?? CLEAR;
  if (shouldRecommendDeload(now, recovery)) return "recovery";
  if (shouldRecommendDeload(now, CLEAR, reading(previous), reading(before))) {
    return "sustained";
  }
  return null;
}

type Sport = "lifting" | "running";

/** A sport's sessions in a week, done and planned. `done` is null when the
 *  document has no count, `planned` null or 0 when the plan holds none. */
export interface SportSessions {
  done: number | null;
  planned: number | null;
}

/** Whether half the planned sessions or more were missed. A session the
 *  plan did not ask for makes up for none it did, and an unknown count is
 *  never read as a miss. */
function missedHalf(sports: readonly SportSessions[]): boolean {
  let done = 0;
  let planned = 0;
  for (const sport of sports) {
    if (!sport.planned) continue;
    if (sport.done === null) return false;
    planned += sport.planned;
    done += Math.min(sport.done, sport.planned);
  }
  return planned > 0 && done * 2 <= planned;
}

interface WeekSessions {
  lifts: SportSessions;
  runs: SportSessions;
}

/** The sports over their usual week, furthest first, with their per cent. */
function overUsual(week: LighterWeekDoc): { sport: Sport; pct: number }[] {
  const agg = week.aggregates ?? {};
  const base = week.baseline ?? {};
  if ((num(base.weeksUsed) ?? 0) < 2) return [];
  const pct = (done: number | undefined, usual: number | undefined) =>
    usual && usual > 0 ? Math.round(((done ?? 0) / usual - 1) * 100) : 0;
  return [
    {
      sport: "lifting" as const,
      pct: pct(num(agg.liftTonnage), num(base.liftTonnage)),
    },
    { sport: "running" as const, pct: pct(num(agg.runKm), num(base.runKm)) },
  ]
    .filter((o) => o.pct > 0)
    .sort((x, y) => y.pct - x.pct);
}

/** The sports over their usual week that the plan holds and that did more
 *  than half of what it asked. */
function overAndOnPlan(week: LighterWeekDoc, sessions: WeekSessions) {
  return overUsual(week).filter(({ sport }) => {
    const count = sport === "lifting" ? sessions.lifts : sessions.runs;
    return !!count.planned && !missedHalf([count]);
  });
}

/**
 * Whether "ease off" fits a week the engine flagged, as advice: the weekly
 * review says it where Train offers to cut the plan. It fits unless half
 * the planned sessions or more were missed, and then only for a planned
 * sport that was done and went over its usual week.
 */
export function easeOffFits(
  week: LighterWeekDoc,
  sessions: WeekSessions
): boolean {
  return (
    !missedHalf([sessions.lifts, sessions.runs]) ||
    overAndOnPlan(week, sessions).length > 0
  );
}

/** The sport a week was trained in, for a week with none over its usual. */
function trainedIn(week: LighterWeekDoc): Sport | "both" {
  const lifted = (num(week.aggregates?.liftSessions) ?? 0) > 0;
  const ran = (num(week.aggregates?.runSessions) ?? 0) > 0;
  return lifted === ran ? "both" : lifted ? "lifting" : "running";
}

const DID: Record<Sport | "both", string> = {
  lifting: "lifted",
  running: "ran",
  both: "trained",
};
const HAVE_DONE: Record<Sport | "both", string> = {
  lifting: "lifted",
  running: "run",
  both: "trained",
};

/** Why, in the sport that carried the week, with its number and what it
 *  is compared with (CODING_STANDARDS' measured words rules: the person
 *  does the training, never "load"). */
function whyLine(
  trigger: LighterWeekTrigger | null,
  { sport, pct }: { sport: Sport | "both"; pct: number | null }
): string {
  const more =
    pct !== null ? `You ${DID[sport]} ${pct}% more than your usual week` : null;
  switch (trigger) {
    case "recovery":
      return more
        ? `${more}, and your recovery score is low.`
        : "Your recovery score is low after a hard week.";
    case "sustained":
      return `You’ve ${HAVE_DONE[sport]} well above your usual week two weeks in a row.`;
    default:
      return more ? `${more}.` : "Your last 7 days point to a lighter week.";
  }
}

/** What taking one does, for the plan the person has. */
function whatItDoes(plan: { lifts: number; runs: number }): string {
  if (plan.lifts && plan.runs) {
    return "A lighter week halves your sets and shortens your runs.";
  }
  if (plan.lifts)
    return "A lighter week halves your sets, at the same weights.";
  if (plan.runs) return "A lighter week makes each run left a step shorter.";
  return "";
}

/**
 * Whether an offer could stand this week, whatever the week's figures
 * say. The plan alone answers it, so Train knows it before the figures
 * are read (`lighterWeekOfferMemory`).
 */
export function lighterWeekOfferCanStand(input: {
  /** `lighterWeekAllowed(programState)`: Train's menu offers one now. */
  lighterWeekAllowed: boolean;
  /** `programState.runPlan.currentWeek`; absent without a race plan. */
  currentWeek: number | undefined;
  /** `programState.runPlan.totalWeeks`; absent without a race plan. */
  totalWeeks: number | undefined;
  /** The race's distance; absent without a race plan. */
  distance: RaceDistance | undefined;
}): boolean {
  // Only a lighter week that can be taken: the banner's button sends the
  // menu's command, which the server refuses otherwise (Lift4 (9)).
  if (!input.lighterWeekAllowed) return false;
  // "Taper IS the deload; no double-deload" (P1d pin 2).
  return !isCurrentWeekInRaceWindDown(
    input.currentWeek,
    input.totalWeeks,
    input.distance
  );
}

/**
 * The one lighter-week decision: an offer with its words, or null.
 */
export function lighterWeekOffer(input: {
  /** The newest performance document. */
  week: LighterWeekDoc | null | undefined;
  /** The one 7 days before it, and 14 (the weekly series' picks). */
  previous?: LighterWeekDoc | null;
  before?: LighterWeekDoc | null;
  /** The sessions the plan holds a week, in each sport. */
  plan: { lifts: number; runs: number };
  /** `lighterWeekAllowed(programState)`: Train's menu offers one now. */
  lighterWeekAllowed: boolean;
  /** `programState.runPlan.currentWeek`; absent without a race plan. */
  currentWeek: number | undefined;
  /** `programState.runPlan.totalWeeks`; absent without a race plan. */
  totalWeeks: number | undefined;
  /** The race's distance; absent without a race plan. */
  distance: RaceDistance | undefined;
}): LighterWeekOffer | null {
  const { week } = input;
  if (!week || !resolveDeloadRecommended(week)) return null;
  if (!lighterWeekOfferCanStand(input)) return null;
  const agg = week.aggregates ?? {};
  const lifts = num(agg.liftSessions);
  const sessions: WeekSessions = {
    lifts: {
      done:
        lifts === undefined ? null : lifts + (num(agg.circuitSessions) ?? 0),
      planned: input.plan.lifts,
    },
    runs: { done: num(agg.runSessions) ?? null, planned: input.plan.runs },
  };
  const onPlan = overAndOnPlan(week, sessions);
  const fits =
    overUsual(week).length > 0
      ? onPlan.length > 0
      : !missedHalf([sessions.lifts, sessions.runs]);
  if (!fits) return null;
  const trigger = lighterWeekTrigger(
    week,
    input.previous ?? null,
    input.before ?? null
  );
  const why = whyLine(
    trigger,
    onPlan[0] ?? { sport: trainedIn(week), pct: null }
  );
  const reason = [why, whatItDoes(input.plan)].filter(Boolean).join(" ");
  return { trigger, why, reason };
}
