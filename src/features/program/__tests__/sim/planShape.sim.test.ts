/**
 * The plan's shape against the simulator (owner, 29 November 2026): the
 * picture on Train and Your plan draws the engine's own plan, never a made-up
 * shape. The owner's mock took its numbers from this persona's trace
 * (`__traces__/run/hybrid-3-4-trim.txt`: a half marathon 16 weeks out, three
 * lifts and four runs a week), and the trace's "plan N min" and the picture's
 * run minutes are one function at one pace (`runMinutesAtPace` at
 * `planEasyPace`). The season is lived again here and the picture worked out
 * each Monday, as Train would on opening.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { planShape } from "@/features/program/planShape";
import type { PlanShape } from "@/features/program/planShapeLayout";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { simulateLiftSeason } from "@/test/sim/liftSeason";
import { HYBRID_3_4_TRIM } from "@/test/sim/runPersonas";

const TRACE = readFileSync(
  new URL("./__traces__/run/hybrid-3-4-trim.txt", import.meta.url),
  "utf8"
);
const [RUNS, LIFTS] = TRACE.split(
  /\n(?=hybrid-3-4-trim · seed 1 · base model · \d+ weeks from \S+ · sessions fitted)/
);

/** The trace's plan weeks: each one's Monday, plan minutes and lighter
 *  lifting week, and the span of its sessions' minutes. */
interface TraceWeek {
  monday: string;
  planWeek: number;
  of: number;
  planMinutes: number;
  lighter: boolean;
  sessionMinutes: [number, number] | null;
}

function traceWeeks(): TraceWeek[] {
  const lifts = new Map<
    string,
    { lighter: boolean; span: [number, number] | null }
  >();
  for (const m of LIFTS.matchAll(
    /^w\d+ (\S+)\s+plan week \d+ (progression|deload)[^\n]*?(?:(\d+)–(\d+) min)?$/gm
  ))
    lifts.set(m[1], {
      lighter: m[2] === "deload",
      span: m[3] ? [Number(m[3]), Number(m[4])] : null,
    });
  const weeks: TraceWeek[] = [];
  for (const m of RUNS.matchAll(
    /^w\d+ (\S+)\s+\w+, plan week (\d+) of (\d+)\s+counted \S+\s+plan (\d+) min/gm
  )) {
    const lift = lifts.get(m[1]);
    // The recovery's weeks after the race keep the race week's counter.
    if (weeks.some((w) => w.planWeek === Number(m[2]))) continue;
    weeks.push({
      monday: m[1],
      planWeek: Number(m[2]),
      of: Number(m[3]),
      planMinutes: Number(m[4]),
      lighter: lift?.lighter ?? false,
      sessionMinutes: lift?.span ?? null,
    });
  }
  return weeks;
}

/** The picture each Monday of the plan, as Train works it out on opening. */
function seasonShapes(): Map<string, PlanShape | null> {
  const shapes = new Map<string, PlanShape | null>();
  simulateLiftSeason(HYBRID_3_4_TRIM, {
    weeks: 16,
    seed: 1,
    observeHome: ({ date, state, profile, recentRuns, recentLayoff }) => {
      if (localWeekKey(parseLocalDate(date)) !== date) return;
      shapes.set(
        date,
        planShape({
          profile,
          programState: state,
          recentLayoff,
          recentRuns,
          today: date,
        })
      );
    },
  });
  return shapes;
}

describe("the plan's shape draws the simulator's plan (hybrid-3-4-trim)", () => {
  const weeks = traceWeeks();
  const shapes = seasonShapes();

  it("reads all sixteen of the trace's weeks", () => {
    expect(weeks.map((w) => w.planWeek)).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 1)
    );
    expect(weeks.map((w) => w.lighter)).toEqual(
      [4, 8, 12, 14, 15, 16].reduce(
        (flags, week) => flags.map((f, i) => f || i === week - 1),
        Array<boolean>(16).fill(false)
      )
    );
  });

  it("each Monday, this week's bar is the week the trace planned", () => {
    for (const week of weeks) {
      const shape = shapes.get(week.monday);
      expect(shape?.kind, week.monday).toBe("race");
      expect(shape?.totalWeeks, week.monday).toBe(week.of);
      const now = shape!.weeks[shape!.now!];
      expect(
        {
          number: now.number,
          runMinutes: now.runMinutes,
          lighter: now.lighter,
        },
        week.monday
      ).toEqual({
        number: week.planWeek,
        runMinutes: week.planMinutes,
        lighter: week.lighter,
      });
      // A session's minutes, the estimate the trace prints for each one
      // the lifter did: the week's sessions average inside that span, to a
      // minute, since a week's warm-ups follow the weights lifted in it.
      if (week.sessionMinutes) {
        const [low, high] = week.sessionMinutes;
        const each = now.liftMinutes / now.liftSessions;
        expect(each, week.monday).toBeGreaterThanOrEqual(low - 1);
        expect(each, week.monday).toBeLessThanOrEqual(high + 1);
      }
    }
  });

  it("on day one the picture holds the trace's lighter weeks and its weeks' minutes", () => {
    const dayOne = shapes.get(weeks[0].monday)!;
    expect(dayOne.now).toBe(0);
    expect(dayOne.weeks.map((w) => w.lighter)).toEqual(
      weeks.map((w) => w.lighter)
    );
    expect(dayOne.weeks.map((w) => w.phase)).toEqual([
      ...Array<string>(4).fill("base"),
      ...Array<string>(9).fill("build"),
      "taper",
      "taper",
      "race",
    ]);
    expect(dayOne.weeks.map((w) => w.runStepBack)).toEqual(
      weeks.map((w) => [4, 8, 12].includes(w.planWeek))
    );
    // The weeks ahead are walked as if each were followed (`raceWeeksAhead`
    // does the same). This runner missed runs in weeks 9 and 12 and was
    // hurt in week 13, and week 13 is the one the rollover built smaller
    // than the day-one picture: 277 minutes where it showed 312, as the
    // engine's own outline of the weeks ahead still showed on 25 May.
    const differ = dayOne.weeks
      .filter((w, i) => w.runMinutes !== weeks[i].planMinutes)
      .map((w) => w.number);
    expect(differ).toEqual([13]);
  });
});
