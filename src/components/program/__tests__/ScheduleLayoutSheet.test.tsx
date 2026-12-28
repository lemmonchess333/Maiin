/**
 * PR-2: ScheduleLayoutSheet hydration + render contract.
 *
 * Pinned here:
 *   - Renders nothing when open=false (the body — and the
 *     useProgrammeScheduleEditor hook inside it — never mounts).
 *   - Nothing changed is "Done"; a change says what it was, and is saved or
 *     reviewed by whether the lift plan is built again; Reset undoes it all.
 *   - Re-opening with a changed `profile` reflects the latest
 *     run-day count (the unmount-on-close hydration contract).
 *
 * vaul's BottomSheet portals out of the test container, so all
 * queries use `screen` (document-wide).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  within,
} from "@testing-library/react";
import ScheduleLayoutSheet from "../ScheduleLayoutSheet";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";

beforeEach(() => {
  cleanup();
});

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: "u-1",
    displayName: "Test",
    email: "t@example.com",
    weeklyWorkoutsTarget: 4,
    weeklyRunDaysTarget: 2,
    runMode: "starter",
    ...overrides,
  } as UserProfile;
}

function makeCallbacks() {
  return {
    updateProfile: vi.fn(async () => ({ ok: true }) as UpdateProfileResult),
    refreshRunSchedule: vi.fn(async () => {}),
    regenerateProgram: vi.fn(async () => {}),
  };
}

describe("ScheduleLayoutSheet — closed", () => {
  it("renders nothing when open=false", () => {
    render(
      <ScheduleLayoutSheet
        open={false}
        onClose={() => {}}
        profile={makeProfile()}
        {...makeCallbacks()}
      />
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("ScheduleLayoutSheet — nothing changed", () => {
  it("is the week, today chosen, and a button that says Done", () => {
    const onClose = vi.fn();
    const callbacks = makeCallbacks();
    render(
      <ScheduleLayoutSheet
        open
        onClose={onClose}
        profile={makeProfile()}
        {...callbacks}
      />
    );
    const sheet = screen.getByRole("dialog", { name: "Your week" });
    expect(sheet).toHaveTextContent("Repeats every week");
    const days = within(sheet).getByRole("group", { name: "Days of the week" });
    expect(within(days).getAllByRole("button", { pressed: true })).toEqual([
      within(days).getAllByRole("button")[(new Date().getDay() + 6) % 7],
    ]);
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(callbacks.updateProfile).not.toHaveBeenCalled();
  });
});

describe("ScheduleLayoutSheet — changing a day", () => {
  const week = [
    { day: 0, type: "rest" },
    { day: 1, type: "lift" },
    { day: 2, type: "rest" },
    { day: 3, type: "both" },
    { day: 4, type: "rest" },
    { day: 5, type: "lift" },
    { day: 6, type: "run" },
  ] as const;
  function openWeek() {
    render(
      <ScheduleLayoutSheet
        open
        onClose={() => {}}
        profile={makeProfile({
          weekSchedule: week.map((d) => ({ ...d })),
          weeklyWorkoutsTarget: 3,
          weeklyRunDaysTarget: 2,
        })}
        {...makeCallbacks()}
      />
    );
  }
  const numbers = () =>
    [...screen.getByLabelText("Your week in numbers").children].map((n) =>
      [n.querySelector("dt")!, n.querySelector("dd")!]
        .map((x) => x.textContent)
        .join(" ")
    );

  it("says what the day was, and what the week was and is", () => {
    openWeek();
    // A day with both is a lift and a run, and one active day.
    expect(numbers()).toEqual(["Lifts 3", "Runs 2", "Active days 4"]);
    fireEvent.click(screen.getByRole("button", { name: "Tuesday: Rest" }));
    expect(screen.getByRole("heading", { name: "Tuesday" })).toBeVisible();
    expect(screen.queryByText(/^Was /)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Both" }));
    expect(screen.getByRole("button", { name: "Tuesday: Both" })).toBeVisible();
    expect(screen.getByText("Was rest")).toBeVisible();
    expect(numbers()).toEqual(["Lifts 34", "Runs 23", "Active days 45"]);
    expect(
      screen.getByText("Four lift days need a new lift plan.")
    ).toBeInTheDocument();
  });

  it("asks for a review only when the lift plan is built again", () => {
    openWeek();
    fireEvent.click(screen.getByRole("button", { name: "Tuesday: Rest" }));
    fireEvent.click(screen.getByRole("radio", { name: "Run" }));
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
    fireEvent.click(screen.getByRole("radio", { name: "Lift" }));
    expect(
      screen.getByRole("button", { name: "Review changes" })
    ).toBeEnabled();
    // Back to what it was by hand: nothing is left to save.
    fireEvent.click(screen.getByRole("radio", { name: "Rest" }));
    expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
  });

  it("puts every day back with Reset", () => {
    openWeek();
    for (const [day, type] of [
      ["Monday: Lift", "Rest"],
      ["Sunday: Rest", "Run"],
    ]) {
      fireEvent.click(screen.getByRole("button", { name: day }));
      fireEvent.click(screen.getByRole("radio", { name: type }));
    }
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(screen.getByRole("button", { name: "Monday: Lift" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Sunday: Rest" })).toBeVisible();
    expect(numbers()).toEqual(["Lifts 3", "Runs 2", "Active days 4"]);
    expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
  });
});

describe("ScheduleLayoutSheet — PR-2 hydration on re-open", () => {
  it("re-opening with a changed profile shows the new schedule (mount-when-open contract)", () => {
    const profileA = makeProfile({
      weekSchedule: [
        { day: 0, type: "rest" },
        { day: 1, type: "lift" },
        { day: 2, type: "run" },
        { day: 3, type: "rest" },
        { day: 4, type: "rest" },
        { day: 5, type: "rest" },
        { day: 6, type: "rest" },
      ],
      weeklyRunDaysTarget: 1,
    });
    const profileB = makeProfile({
      weekSchedule: [
        { day: 0, type: "rest" },
        { day: 1, type: "both" },
        { day: 2, type: "both" },
        { day: 3, type: "both" },
        { day: 4, type: "rest" },
        { day: 5, type: "rest" },
        { day: 6, type: "rest" },
      ],
      weeklyRunDaysTarget: 3,
      weeklyWorkoutsTarget: 3,
    });
    const callbacks = makeCallbacks();

    // Open with profileA → expect 1 Run day visible in the chip
    // row (Tue, day=2).
    const { rerender } = render(
      <ScheduleLayoutSheet
        open={true}
        onClose={() => {}}
        profile={profileA}
        {...callbacks}
      />
    );
    expect(screen.getAllByRole("button", { name: "Tuesday: Run" }).length).toBe(
      1
    );
    expect(screen.queryAllByRole("button", { name: /day: Both$/ }).length).toBe(
      0
    );

    // Close → body unmounts.
    rerender(
      <ScheduleLayoutSheet
        open={false}
        onClose={() => {}}
        profile={profileA}
        {...callbacks}
      />
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    // Re-open with profileB → body remounts, useState initialisers
    // run fresh against profileB. Without the mount-when-open
    // contract the chips would still show profileA's layout.
    rerender(
      <ScheduleLayoutSheet
        open={true}
        onClose={() => {}}
        profile={profileB}
        {...callbacks}
      />
    );
    expect(screen.getAllByRole("button", { name: /day: Both$/ }).length).toBe(
      3
    );
    expect(screen.queryAllByRole("button", { name: /: Run/i }).length).toBe(0);
  });
});

describe("ScheduleLayoutSheet — the week it draws", () => {
  function openSheet() {
    render(
      <ScheduleLayoutSheet
        open={true}
        onClose={() => {}}
        profile={makeProfile()}
        {...makeCallbacks()}
      />
    );
  }

  it("starts on Monday, as setup's preview and Train's run week do", () => {
    openSheet();
    const days = screen
      .getAllByRole("button", { name: /day: / })
      .map((button) => button.getAttribute("aria-label")?.split(":")[0]);
    expect(days).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]);
  });
});
