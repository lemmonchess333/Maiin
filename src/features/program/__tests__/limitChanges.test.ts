/**
 * A lift plan as its limits come and go (H1): which squat a sore knee
 * gets, that no slot is filled with more leg work for it, and that taking a
 * limit off, or coming home from a week away, gives the plan back.
 */
import { describe, expect, it } from "vitest";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { contraindicatedFor } from "../injurySubstitutions";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import type { ProgramState } from "../programTypes";

interface Limits {
  injuries: string[];
  equipment: string;
}
type Level = "beginner" | "intermediate";
const TODAY = "2026-12-28";
const SETUPS = ["full_gym", "home_gym", "minimal", "no_equipment"];

const newPlan = (level: Level, days: number, limits: Limits): ProgramState =>
  buildOnboardingPlan(
    {
      primaryGoal: "general",
      daysPerWeek: days,
      sessionMinutes: 45,
      equipment: limits.equipment,
      injuries: limits.injuries.length ? limits.injuries : ["none"],
      gender: "female",
      weightKg: 65,
      experience: level,
      runFrequency: "none",
      runMode: "freeform",
      weeklyRunDays: 0,
      raceDistance: "10k",
      raceTargetDate: "",
    } as unknown as OnboardingDraft,
    "recomp",
    TODAY,
    {}
  ).programState;

/** Limits changed in Settings, on the plan the person has. */
const save = (
  state: ProgramState,
  level: Level,
  days: number,
  previousLimits: Limits,
  limits: Limits
): ProgramState =>
  buildPlan({
    primaryGoal: "general",
    nutritionPhase: "recomp",
    experience: level,
    previousExperience: level,
    bodyweightKg: 65,
    sex: "female",
    liftDays: days,
    sessionMinutes: 45,
    previousSessionMinutes: 45,
    preferredSplit: "full_body",
    runMode: "freeform",
    weeklyRunDays: 0,
    ...limits,
    previousLimits,
    currentDate: "2026-12-29",
    existingState: state,
    preserveHistory: true,
  } as unknown as PlanBuilderInput).programState;

const lifts = (state: ProgramState) =>
  state.workouts.flatMap((day) => day.exercises);
const ids = (state: ProgramState) =>
  state.workouts.map((day) => day.exercises.map((ex) => ex.exerciseId));
/** Each slot's movement: which of two squats comes first in the week may
 *  change places. */
const movements = (state: ProgramState) =>
  state.workouts.map((day) => day.exercises.map((ex) => ex.movementCategory));
const kneeSets = (state: ProgramState) =>
  lifts(state)
    .filter(
      (ex) =>
        ex.movementCategory === "knee_dominant" &&
        // Filed with the squats, and no work for a knee.
        ex.exerciseId !== "single-leg-calf-raise"
    )
    .reduce((sum, ex) => sum + ex.sets, 0);

const KNEES = [["knee"], ["knee", "lower_back"], ["knee", "shoulder"]];
const cases = SETUPS.flatMap((equipment) =>
  (["beginner", "intermediate"] as const).map(
    (level) => [equipment, level] as const
  )
);

describe("a sore knee's squats", () => {
  it.each(cases)(
    "%s, %s: only the squat that suits the level, nothing sore, and no more leg sets than with no limits",
    (equipment, level) => {
      const notTheirs =
        level === "beginner" ? "bulgarian-split" : "goblet-box-squat";
      for (const days of [2, 3, 4, 5]) {
        const none = { injuries: [], equipment };
        const healthy = newPlan(level, days, none);
        for (const injuries of KNEES) {
          const limits = { injuries, equipment };
          const at = `${String(days)} days, ${injuries.join("+")}`;
          const built = newPlan(level, days, limits);
          const changed = save(healthy, level, days, none, limits);
          for (const state of [built, changed]) {
            const held = lifts(state);
            const names = held.map((ex) => ex.exerciseId);
            if (
              !healthy ||
              !lifts(healthy).some((ex) => ex.exerciseId === notTheirs)
            )
              expect(names, at).not.toContain(notTheirs);
            expect(
              names.filter((id) => contraindicatedFor(id, injuries).length),
              at
            ).toEqual([]);
            // The time fit may give a lift that stays one set of a slot that
            // went.
            expect(kneeSets(state), at).toBeLessThanOrEqual(
              kneeSets(healthy) + 1
            );
          }
        }
      }
    }
  );
});

describe("a limit taken off", () => {
  it.each(cases)(
    "%s, %s: gives the lifts back, and no note of it stays",
    (equipment, level) => {
      for (const days of [2, 3, 4])
        for (const area of [
          "knee",
          "lower_back",
          "shoulder",
          "wrist",
          "elbow",
        ]) {
          const none = { injuries: [], equipment };
          const sore = { injuries: [area], equipment };
          const at = `${String(days)} days, ${area}`;
          const own = newPlan(level, days, none);
          const back = save(
            save(own, level, days, none, sore),
            level,
            days,
            sore,
            none
          );
          expect(movements(back), at).toEqual(movements(own));
          expect(
            lifts(back).filter((ex) => ex.notes?.includes("for your")),
            at
          ).toEqual([]);
        }
    }
  );
});

describe("a week away with no equipment", () => {
  it.each(["full_gym", "home_gym", "minimal"])(
    "from %s and back gives the plan back",
    (equipment) => {
      const home = { injuries: [], equipment };
      const away = { injuries: [], equipment: "no_equipment" };
      for (const level of ["beginner", "intermediate"] as const)
        for (const days of [2, 3, 4]) {
          const own = newPlan(level, days, home);
          const hotel = save(own, level, days, home, away);
          expect(ids(hotel)).not.toEqual(ids(own));
          const again = save(hotel, level, days, away, home);
          const at = `${level}, ${String(days)} days`;
          expect(movements(again), at).toEqual(movements(own));
          // Home's own lifts, none of the floor's.
          const theirs = new Set(ids(own).flat());
          expect(
            ids(again)
              .flat()
              .filter((id) => !theirs.has(id)),
            at
          ).toEqual([]);
        }
    }
  );
});

describe("a floor plan's note", () => {
  it("says a lift is there for the sore area, not for the kit", () => {
    const sore = { injuries: ["shoulder", "wrist"], equipment: "no_equipment" };
    const notes = lifts(newPlan("beginner", 3, sore)).map((ex) => ex.notes);
    expect(
      notes.filter((note) => note?.endsWith("for your shoulder and wrist."))
        .length
    ).toBeGreaterThan(0);
    for (const note of notes) expect(note ?? "").not.toMatch(/equipment/);
  });
});
