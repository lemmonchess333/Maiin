import type { ReadinessInput } from "@/lib/readiness";

/**
 * One morning read both ways, for the readiness tile: the told week's
 * Tuesday, hard intervals the day after squats, and a short night. The
 * words are the app's own (`readinessFor`), which is not in the page:
 * `__tests__/proPage.test.tsx` asks it the same and compares.
 */
export const READINESS_MORNING = {
  feel: null,
  hardRunYesterday: false,
  legDayYesterday: true,
  todayLoadsLegs: false,
  todayHardRun: true,
  body: {
    sleepMinutes: 340,
    usualSleepMinutes: 450,
    restingHr: 52,
    usualRestingHr: 52,
    hrv: null,
    usualHrv: null,
  },
} as const satisfies ReadinessInput;

export const READINESS_SAID = {
  free: {
    word: "Steady",
    line: "Leg day yesterday, before today’s hard run",
  },
  pro: {
    word: "Go easy",
    line: "5 h 40 min of sleep last night, against your usual 7 h 30 min",
  },
} as const;

/** What it read: the last two on Pro alone. */
export const READINESS_READ = [
  { what: "Yesterday", is: "Leg day" },
  { what: "Today", is: "Hard run" },
  { what: "Sleep", is: "5 h 40 min", pro: true },
  { what: "Resting heart rate", is: "52, as usual", pro: true },
] as const;
