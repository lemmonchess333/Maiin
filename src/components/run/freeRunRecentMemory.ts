import {
  getFreeformCadence,
  type FreeformCadence,
} from "@/lib/freeformCadence";
import { readJson, writeString } from "@/lib/localStore";

/**
 * What a free runner's recent-runs block last drew, kept on the phone for
 * the placeholder that holds its place the next time.
 *
 * The block is one of four sizes: a sentence before the first run, a
 * sentence after a few weeks off, a card with the cadence and the last
 * run, and that card with this week's three figures. Which one it is
 * depends on runs the Run tab has not read yet when it first draws. A
 * placeholder of one fixed size (it was two short bars) moved the offer
 * cards and "Edit run plan" under it by 48 px for every runner with a run
 * in the last four weeks, each time the tab opened.
 *
 * So the block remembers the facts its size comes from: the last run and
 * the week that had figures. They are read again against today's date, so
 * a run that has since aged out of the four weeks, or a week that has
 * turned, holds the place of what will be drawn now and not what was
 * drawn then. Per account: the key carries the uid.
 */

/** The run the block's last line is written from. */
export interface RecentRun {
  /** Metres. */
  distance: number;
  /** Seconds. */
  duration: number;
  /** Seconds per kilometre; 0 when the run has none. */
  avgPace: number;
  completedAt: Date;
}

/** Everything the block draws. */
export interface RecentRunsView {
  cadence: FreeformCadence;
  /** This week's figures, or null in a week with no run yet. */
  week: { metres: number; runs: number; avgPace: number } | null;
  lastRun: RecentRun | null;
}

interface Stored {
  /** Runs in the cadence line, for a stand-in of the same length. */
  count: number;
  /** The week whose figures were drawn, or null when none were. */
  week: string | null;
  last: {
    distance: number;
    duration: number;
    avgPace: number;
    at: number;
  } | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The Run tab reads 30 days of runs (`useRunningStats(30)`), so a last
 *  run older than that is one the block will not be given: it draws the
 *  first-run sentence. */
const READ_WINDOW_DAYS = 30;

const FIRST_RUN: RecentRunsView = {
  cadence: { kind: "cold-start" },
  week: null,
  lastRun: null,
};

/** Stand-in figures for a week's three numbers. Their cells are one line
 *  each whatever the numbers are, so any figures hold the place. */
const STAND_IN_WEEK = { metres: 0, runs: 0, avgPace: 0 };

function isStored(value: unknown): value is Stored {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if (typeof v.count !== "number") return false;
  if (v.week !== null && typeof v.week !== "string") return false;
  if (v.last === null) return true;
  if (!v.last || typeof v.last !== "object") return false;
  const last = v.last as Record<string, unknown>;
  return (
    typeof last.distance === "number" &&
    typeof last.duration === "number" &&
    typeof last.avgPace === "number" &&
    typeof last.at === "number" &&
    Number.isFinite(last.at)
  );
}

/**
 * The record of a drawn block, as the string that is stored. A string so
 * the caller can tell cheaply whether anything in it changed.
 */
export function recentRunsRecord(
  view: RecentRunsView,
  weekKey: string
): string {
  const stored: Stored = {
    count: view.cadence.kind === "cadence" ? view.cadence.count : 0,
    week: view.week ? weekKey : null,
    last: view.lastRun
      ? {
          distance: view.lastRun.distance,
          duration: view.lastRun.duration,
          avgPace: view.lastRun.avgPace,
          at: view.lastRun.completedAt.getTime(),
        }
      : null,
  };
  return JSON.stringify(stored);
}

/** Keeps a record for the account. A phone that refuses storage keeps
 *  nothing, and the next visit holds the default's place. */
export function rememberRecentRuns(uid: string, record: string): void {
  const key = `${uid}:tropos.runTab.recentRuns`;
  writeString(key, record);
}

/**
 * What to hold the place of while the runs are read.
 *
 * With nothing remembered (a first visit on this phone) the answer is a
 * guess. An account the server has stamped as never having saved a
 * session (`newAccount`) gets the first-run sentence, which is certain.
 * Any other gets the card with the cadence and the last run: the shape a
 * runner has on most days, and the one in the middle, so a wrong guess
 * moves the page less than either end would.
 */
export function heldRecentRuns({
  uid,
  now,
  weekKey,
  newAccount,
}: {
  uid: string;
  now: Date;
  /** This week's key (`localWeekKey`). */
  weekKey: string;
  /** The account is known to have saved no session yet. */
  newAccount: boolean;
}): RecentRunsView {
  const key = `${uid}:tropos.runTab.recentRuns`;
  const stored = readJson<unknown>(key, null);
  if (!isStored(stored)) {
    if (newAccount) return FIRST_RUN;
    return {
      cadence: { kind: "cadence", count: 1, weeks: 4 },
      week: null,
      lastRun: {
        distance: 5000,
        duration: 30 * 60,
        avgPace: 360,
        completedAt: new Date(now.getTime() - 2 * DAY_MS),
      },
    };
  }
  if (!stored.last) return FIRST_RUN;
  const lastRun: RecentRun = {
    distance: stored.last.distance,
    duration: stored.last.duration,
    avgPace: stored.last.avgPace,
    completedAt: new Date(stored.last.at),
  };
  const cadence = getFreeformCadence([lastRun.completedAt], now);
  if (cadence.kind === "cold-start") return FIRST_RUN;
  if (cadence.kind === "lapsed") {
    return cadence.lastRunDaysAgo >= READ_WINDOW_DAYS
      ? FIRST_RUN
      : { cadence, week: null, lastRun };
  }
  return {
    cadence: { ...cadence, count: Math.max(1, stored.count) },
    // Figures drawn in another week say nothing of this one: on a Monday
    // the week starts with no run, and the card is the shorter one.
    week: stored.week === weekKey ? STAND_IN_WEEK : null,
    lastRun,
  };
}
