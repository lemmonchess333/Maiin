import type { DayKey, SiteSession } from "@/website/data/types";

/** The part of a session a week's row draws. */
export type HybridSession = Pick<
  SiteSession,
  "kind" | "name" | "short" | "minutes"
>;

export interface HybridDay {
  key: DayKey;
  sessions: readonly HybridSession[];
}

/** A lift missed, and where the app's own layout puts the rest. */
export interface MissedLift {
  session: string;
  from: DayKey;
  /** The lift that goes to the day before the long run, ahead of its turn. */
  ahead: string;
  /** The leg day it goes ahead of, and the day that one waits for. */
  waits: string;
  waitsFor: DayKey;
  /** The lift the week has no day left for: first of the next. */
  nextWeek: string;
  days: readonly HybridDay[];
}
