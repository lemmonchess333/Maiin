/**
 * Progress's list of muscles holds every muscle the weekly review counts,
 * whatever was lifted and whatever the person's days fit: the ones judged,
 * then the ones with nothing to judge.
 */
import { expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import { JUDGEMENT_MUSCLE_ORDER } from "@/features/program/volumeModel";
import { MUSCLE_GROUPS } from "../reviewWeek";
import { musclesWithNoTarget, performedWeeklyVolume } from "../performedVolume";

const LIFTS = [
  { exerciseId: "bench-press", exerciseName: "Bench Press" },
  { exerciseId: "barbell-row", exerciseName: "Barbell Row" },
  { exerciseId: "barbell-squat", exerciseName: "Barbell Squat" },
];

it("names every muscle once, judged or not", () => {
  assertProperty(
    fc.property(
      fc.array(fc.tuple(fc.constantFrom(...LIFTS), fc.nat({ max: 6 })), {
        minLength: 1,
        maxLength: 6,
      }),
      fc.array(fc.nat({ max: 12 }), {
        minLength: MUSCLE_GROUPS,
        maxLength: MUSCLE_GROUPS,
      }),
      (lifts, floors) => {
        const judged = performedWeeklyVolume(
          [
            {
              date: "2026-09-23",
              exercises: lifts.map(([lift, sets]) => ({
                ...lift,
                sets: Array.from({ length: sets }, () => ({ reps: 8 })),
              })),
            },
          ],
          {
            weekKeys: ["2026-09-21"],
            primaryGoal: "hypertrophy",
            targets: new Map(
              JUDGEMENT_MUSCLE_ORDER.map((muscle, i) => [
                muscle,
                { mv: 0, low: floors[i], high: 20 },
              ])
            ),
          }
        );
        const rest = musclesWithNoTarget(judged);
        // No week to judge has nothing to list.
        if (judged.length === 0) {
          expect(rest).toEqual([]);
          return;
        }
        expect([...judged.map((row) => row.muscle), ...rest].sort()).toEqual(
          [...JUDGEMENT_MUSCLE_ORDER].sort()
        );
        for (const muscle of rest)
          expect(floors[JUDGEMENT_MUSCLE_ORDER.indexOf(muscle)]).toBe(0);
      }
    )
  );
});
