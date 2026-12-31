/**
 * What a planned run is and what may be said of it, worked out once for
 * Train's card, the day's sheet, Home's day card and the run screen
 * (`plannedRunFacts.ts`). The words themselves are their own modules' tests;
 * these hold which of them a run gets.
 */
import { describe, expect, it, vi } from "vitest";
import type {
  ProgramState,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import type { UserProfile } from "@/lib/auth";
import { FIRST_HARD_BACK_LINE, TIMED_LONG_RUN_WHY } from "@/lib/returnRunWhy";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { plannedRunFacts } from "../plannedRunFacts";

vi.mock("@/lib/firebase", () => ({ db: {}, auth: {}, functions: {} }));

/** Wednesday of week 6 of a 10-week half marathon plan. */
const WEEK = "2027-03-01";
const run = (
  templateId: string,
  more: Partial<ScheduledRunDay> = {}
): ScheduledRunDay => ({
  id: "run",
  dayIndex: 3,
  date: "2027-03-03",
  weekKey: WEEK,
  templateId,
  type: RUN_TEMPLATES.find((t) => t.id === templateId)!.type,
  status: "planned",
  ...more,
});

function facts(
  runDay: ScheduledRunDay | null,
  {
    targetTimeS,
    back,
    done,
    template,
    ...profile
  }: {
    /** The goal time, for a run at race pace. */
    targetTimeS?: number;
    /** Back from 60 days off on this day. */
    back?: string;
    done?: boolean;
    template?: string;
  } & Partial<UserProfile> = {}
) {
  const raceGoal = {
    distance: "half",
    targetDate: "2027-04-04",
    ...(targetTimeS ? { targetTimeS } : {}),
  };
  return plannedRunFacts({
    runDay,
    done,
    template: RUN_TEMPLATES.find((t) => t.id === template),
    unit: "km",
    rollingContexts: null,
    profile: {
      uid: "u1",
      runMode: "race_prep",
      raceGoal,
      // A 25:00 5K, confirmed.
      runFitness: {
        benchmark: { distanceM: 5000, timeS: 1500 },
        vdot: 38.3,
        source: "race",
        updatedAt: "2027-02-01T00:00:00.000Z",
        pendingConfirmation: false,
      },
      maxHeartRate: 190,
      ...profile,
    } as unknown as UserProfile,
    programState: {
      runDays: runDay ? [runDay] : [],
      runPlan: {
        mode: "race_prep",
        raceGoal,
        totalWeeks: 10,
        currentWeek: 5,
        ...(back
          ? {
              comingBack: {
                lastRun: "2026-12-30",
                back,
                daysOff: 60,
                before: {
                  longestKm: 14,
                  longestMinutes: 80,
                  otherMinutes: 90,
                  ranHard: true,
                  backToBack: false,
                },
              },
            }
          : {}),
      },
    } as unknown as ProgramState,
  });
}

describe("plannedRunFacts", () => {
  it("gives a run its name, size, pace, heart rate and reason", () => {
    const tempo = facts(run("tempo_20"))!;
    expect(tempo.name).toBe("20 Min Tempo");
    expect(tempo.dose).toEqual(["30 min"]);
    expect(tempo.pace).toMatch(/^\d:\d\d–\d:\d\d \/km$/);
    expect(tempo.heartRate).toHaveLength(3);
    expect(tempo.heartRateShort).toHaveLength(1);
    expect(tempo.feel).toMatch(/^Comfortably hard/);
    expect(tempo.why).toBeTruthy();
    expect(tempo.byFeel).toBe(false);
  });

  it("reads the session the day was swapped for", () => {
    const swapped = facts(run("tempo_20", { userOverride: "easy_30" }))!;
    expect(swapped.template.id).toBe("easy_30");
    expect(swapped.name).toBe("Easy 30");
    expect(swapped.feel).toMatch(/^Easy/);
  });

  // The person's paces come from before the break, whatever the session is.
  it.each(["tempo_20", "5k_pace_4x800", "4x1k", "8x200", "hills_6x60s"])(
    "sends %s, the first hard run back, by feel with no pace or heart rate",
    (id) => {
      const first = facts(run(id), { back: "2027-02-22" })!;
      expect(first.byFeel).toBe(true);
      expect(first.feel).toBe(FIRST_HARD_BACK_LINE);
      expect(first.why).toMatch(/^Your first harder run since your break/);
      expect(first.pace).toBeNull();
      expect(first.heartRate).toEqual([]);
      expect(first.heartRateShort).toEqual([]);
      // "Why this run" still says how the session itself should feel.
      expect(first.about.feel).not.toBe(FIRST_HARD_BACK_LINE);
    }
  );

  it("keeps the pace of a tempo at the person's own goal pace", () => {
    // 1:55:00, near what a 25:00 5K gives for a half.
    const goal = facts(run("tempo_20"), {
      targetTimeS: 6900,
      back: "2027-02-22",
    })!;
    expect(goal.racePace?.kind).toBe("tempo");
    expect(goal.name).toBe("20 Min Tempo at race pace");
    expect(goal.byFeel).toBe(false);
    expect(goal.pace).toBe("5:27 /km");
  });

  it("gives no pace to a run-walk, a time trial or a person with no benchmark", () => {
    const runWalk = RUN_TEMPLATES.find((t) => t.config.runWalk)!.id;
    expect(facts(run(runWalk))!.pace).toBeNull();
    expect(facts(run("time_trial_5k"))!.pace).toBeNull();
    expect(facts(run("tempo_20"), { runFitness: undefined })!.pace).toBeNull();
  });

  it("names the trial an easy run can be, until it has been run", () => {
    const offered = run("easy_40", {
      trainingBasis: {
        originalTemplateId: "time_trial_5k",
        confirmedAt: "2027-03-01",
        reason: "trialOffer",
      },
    });
    expect(facts(offered)!.name).toBe("Easy 40 or 5K time trial");
    expect(facts(offered, { done: true })!.name).toBe("Easy 40");
  });

  it("says a long run by time is by time, unless it was swapped", () => {
    const timed = run("long_time_90", {
      trainingBasis: {
        originalTemplateId: "long_16k",
        confirmedAt: "2027-03-01",
        reason: "timed",
      },
    });
    expect(facts(timed)).toMatchObject({
      timedForNow: true,
      why: TIMED_LONG_RUN_WHY,
    });
    expect(facts({ ...timed, userOverride: "easy_30" })!.timedForNow).toBe(
      false
    );
  });

  it("reads another session the run screen is opened on, off the day's own", () => {
    const other = facts(run("tempo_20"), {
      template: "4x1k",
      back: "2027-02-22",
    })!;
    expect(other.template.id).toBe("4x1k");
    // It isn't the run the plan gave, so it isn't the return's first.
    expect(other.byFeel).toBe(false);
    expect(facts(null, { template: "easy_30" })!.name).toBe("Easy 30");
  });

  it("has no reason to give a free run, and nothing to say of no run", () => {
    const free = facts(run("easy_30"), { runMode: "freeform" })!;
    expect(free.why).toBeNull();
    expect(free.feel).toMatch(/^Easy/);
    expect(facts(null)).toBeNull();
    expect(facts(run("easy_30", { templateId: "gone" }))).toBeNull();
  });
});
