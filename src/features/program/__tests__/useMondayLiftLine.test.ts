// @vitest-environment jsdom
/**
 * What the offer to do Sunday's long run on Monday says of that day's lift
 * (`useMondayLiftLine`): it stays while one is open on the phone.
 */
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import type { UserProfile } from "@/lib/auth";
import { openLiftSession } from "../openLiftSession";
import type { ProgramState } from "../programTypes";
import { useMondayLiftLine } from "../useMondayLiftLine";

const MONDAY = "2026-03-09";
const day = (dayName: string, movementCategory: string) => ({
  dayName,
  dayType: "x",
  completed: false,
  exercises: [{ movementCategory }],
});
const plan = {
  weekNumber: 1,
  liftWeekKey: MONDAY,
  workouts: [day("Lower", "knee_dominant"), day("Upper", "vertical_pull")],
} as unknown as ProgramState;
const profile = {
  uid: "u1",
  weekSchedule: [
    { day: 1, type: "lift" },
    { day: 4, type: "lift" },
  ],
} as unknown as UserProfile;

it("says the lift stays while one is open, and moves once it is closed", () => {
  const { result } = renderHook(() => useMondayLiftLine(plan, profile, MONDAY));
  const moves =
    "Monday’s lift becomes Upper, and Lower moves later in the week.";
  expect(result.current).toBe(moves);
  let close = () => {};
  act(() => {
    close = openLiftSession();
  });
  expect(result.current).toBe(
    "Monday’s lift stays: Lower, which works your legs."
  );
  act(() => close());
  expect(result.current).toBe(moves);
});

it("says nothing with no plan or profile yet", () => {
  expect(
    renderHook(() => useMondayLiftLine(null, null, MONDAY)).result.current
  ).toBeNull();
});
