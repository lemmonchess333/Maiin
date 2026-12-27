// @vitest-environment jsdom
/**
 * Home's Start on a Monday. Train stays mounted behind Home and can hold
 * last week's plan, its days done, for a moment after Home has moved on.
 */
import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { ProgramState } from "../programTypes";
import { useLiftSession } from "../useLiftSession";
import { restoreRealTimers } from "@/test/fakeTimers";

const auth = vi.hoisted(() => ({
  profile: { uid: "u1", runMode: "freeform", raceGoal: null },
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => auth, useUid: () => "u1" }));

const THIS_WEEK = localWeekKey();
const LAST_WEEK = localDateString(addLocalDays(parseLocalDate(THIS_WEEK), -7));
const plan = (liftWeekKey: string, completed: boolean) =>
  ({
    weekNumber: 1,
    liftWeekKey,
    currentWorkoutIndex: 0,
    runDays: [],
    workouts: [
      { dayType: "full_a", name: "Full Body A", exercises: [], completed },
    ],
  }) as unknown as ProgramState;

const inFlight = {
  drafts: [],
  routines: [],
  refresh: vi.fn(),
} as unknown as Parameters<typeof useLiftSession>[0]["inFlight"];

function train(link: string, programState: ProgramState) {
  const view = renderHook(
    (state: ProgramState) =>
      useLiftSession({
        programState: state,
        inFlight,
        linkedDay: 0,
        viewingHistory: false,
      }),
    {
      initialProps: programState,
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[link]}>{children}</MemoryRouter>
      ),
    }
  );
  return {
    open: () => view.result.current.sessionOpen,
    variant: () => view.result.current.sessionVariant,
    get: (next: ProgramState) => view.rerender(next),
  };
}

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
afterEach(() => restoreRealTimers());

it("starts the day once last week's plan has given way to this week's", () => {
  const page = train("/program?day=0&start=1", plan(LAST_WEEK, true));
  expect(page.open()).toBe(false);
  page.get(plan(THIS_WEEK, false));
  expect(page.open()).toBe(true);
});

it("does not start last week's session while this week's is on its way", () => {
  const page = train("/program?day=0&start=1&easier=1", plan(LAST_WEEK, false));
  expect(page.open()).toBe(false);
  page.get(plan(THIS_WEEK, false));
  expect(page.open()).toBe(true);
  expect(page.variant()).toBe("easier_today");
});

it("goes on with the plan it has when this week's does not come", () => {
  const page = train("/program?day=0&start=1", plan(LAST_WEEK, false));
  act(() => vi.advanceTimersByTime(3000));
  expect(page.open()).toBe(true);
});

it("starts at once on any other day, and only opens a day that is done", () => {
  expect(train("/program?day=0&start=1", plan(THIS_WEEK, false)).open()).toBe(
    true
  );
  const done = train("/program?day=0&start=1", plan(THIS_WEEK, true));
  expect(done.open()).toBe(false);
  // The link was read: the day coming back later does not start itself.
  done.get(plan(THIS_WEEK, false));
  expect(done.open()).toBe(false);
});
