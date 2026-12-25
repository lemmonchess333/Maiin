/**
 * Run24 (11), deep dive D14: Home's weekly race check through whole
 * marathon seasons, read as Home reads it each day the app is opened, from
 * the plan, the profile and the runs it read then (`observeHome`).
 *
 * - The owner's marathon (`OWNER_MARATHON`): at seed 20 the long runs at
 *   the end of the build are missed while most of the rest is run, and the
 *   check opens the sheet in the last build week.
 * - The reviewer's runner: the same set-up with a 10K benchmark at VDOT 27
 *   (easy about 8:30 /km), whose marathon's 180-minute ceiling holds the
 *   plan's long run to 20 km, under half the race. Going out for every run
 *   they never hear it; before, reach in the taper was the 20 km done,
 *   under 21.1, and the sheet opened in each of its three weeks. Missing
 *   some, they hear it once, in the last build week.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { raceLongRunCheck } from "@/features/program/raceLongRunCheck";
import { getPhaseForWeek } from "@/features/program/runPlanTiming";
import { simulateLiftSeason, type LiftPersona } from "@/test/sim/liftSeason";
import { OWNER_MARATHON } from "@/test/sim/runPersonas";
import { raceTimeS } from "@/test/sim/runSeason";

const SEED = 20;
/** To the race, through its recovery and on. */
const WEEKS = 33;
/** Each season takes a few seconds here; CI's slowest jobs run several
 *  suites at once. */
const TIMEOUT = 60_000;

/** A week of the season, by its Monday: the plan's phase, the peak it
 *  carried, whether the check opened the sheet on a day of it, and whether
 *  they ran at all. */
interface CheckedWeek {
  phase: string;
  peakKm: number | null;
  opened: boolean;
  ran: boolean;
}

function checkedSeason(
  persona: LiftPersona,
  seed = SEED
): Map<string, CheckedWeek> {
  const weeks = new Map<string, CheckedWeek>();
  const season = simulateLiftSeason(persona, {
    weeks: WEEKS,
    seed,
    observeHome: ({ date, state, profile, recentRuns }) => {
      const runPlan = state.runPlan;
      const distance = runPlan?.raceGoal?.distance as "marathon" | undefined;
      const phase =
        runPlan?.phase === "recovery"
          ? "recovery"
          : distance &&
              runPlan?.currentWeek !== undefined &&
              runPlan.totalWeeks !== undefined
            ? getPhaseForWeek(runPlan.currentWeek, runPlan.totalWeeks, distance)
            : "none";
      const opened =
        raceLongRunCheck({
          profile,
          programState: state,
          recentRuns,
          today: date,
        }) !== null;
      const key = localWeekKey(parseLocalDate(date));
      weeks.set(key, {
        phase,
        peakKm: runPlan?.peakLongRunKm ?? null,
        opened: (weeks.get(key)?.opened ?? false) || opened,
        ran: false,
      });
    },
  });
  for (const { weekStart, counted } of season.runWeeks) {
    const week = weeks.get(weekStart);
    if (week) week.ran = counted > 0;
  }
  return weeks;
}

const openedWeeks = (weeks: Map<string, CheckedWeek>) =>
  [...weeks].filter(([, w]) => w.opened).map(([key, w]) => [key, w.phase]);

/** The owner's set-up, run by the reviewer's runner. */
const slowRunner = (runShare: number): LiftPersona => ({
  ...OWNER_MARATHON,
  name: `owner-marathon-vdot-27-${String(runShare)}`,
  running: {
    ...OWNER_MARATHON.running!,
    runner: { ...OWNER_MARATHON.running!.runner, vdot: 27 },
    runShare,
    benchmark: {
      distanceM: 10000,
      timeS: Math.round(raceTimeS(27, 10000, 0)),
    },
  },
});

/** The long runs of the last build weeks lost: weeks 20 to 22 of the season,
 *  or from `from`. It was left to a seed whose luck lost them, and each
 *  change to the weeks moved the luck. */
const missesTheLastLongRuns = (
  persona: LiftPersona,
  from = 20
): LiftPersona => ({
  ...persona,
  actions: {
    ...persona.actions,
    sundaysOut: {
      weeks: [19, 20, 21, 22].filter((week) => week >= from),
      onMonday: false,
    },
  },
});

describe("the weekly race check through a marathon season", () => {
  it(
    "opens in the owner's last build week, after three weeks without a long run",
    () => {
      // Plan week 21 of 25: one build week left.
      expect(
        openedWeeks(checkedSeason(missesTheLastLongRuns(OWNER_MARATHON)))
      ).toEqual([["2026-08-03", "build"]]);
    },
    TIMEOUT
  );

  it(
    "never opens for a runner at the long run's ceiling who goes out for every run",
    () => {
      // Seed 1 runs every week of it. In seed 20 the modelled runner is hurt
      // two weeks before the taper, and a break lowers the peak.
      const weeks = checkedSeason(slowRunner(1), 1);
      const build = [...weeks.values()].filter((w) => w.phase === "build");
      expect(build.length).toBeGreaterThan(0);
      expect(build.filter((w) => !w.ran)).toEqual([]);
      // What the plan builds to, all through the build: under half the
      // marathon.
      for (const week of build) expect(week.peakKm).toBe(20);
      expect(openedWeeks(weeks)).toEqual([]);
    },
    TIMEOUT
  );

  it(
    "opens in the last two build weeks for the same runner missing the last four long runs",
    () => {
      expect(
        openedWeeks(checkedSeason(missesTheLastLongRuns(slowRunner(0.85), 19)))
      ).toEqual([
        ["2026-07-27", "build"],
        ["2026-08-03", "build"],
      ]);
    },
    TIMEOUT
  );
});
