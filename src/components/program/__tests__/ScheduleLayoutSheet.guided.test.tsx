// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import ScheduleLayoutSheet from "../ScheduleLayoutSheet";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";

afterEach(cleanup);

const profile = {
  uid: "u1",
  weeklyWorkoutsTarget: 4,
  weeklyRunDaysTarget: 0,
  runMode: "freeform",
  weekSchedule: [
    { day: 0, type: "rest" },
    { day: 1, type: "lift" },
    { day: 2, type: "rest" },
    { day: 3, type: "lift" },
    { day: 4, type: "lift" },
    { day: 5, type: "lift" },
    { day: 6, type: "rest" },
  ],
} as UserProfile;

function setup(updateResult: UpdateProfileResult = { ok: true }) {
  const callbacks = {
    onClose: vi.fn(),
    onSaved: vi.fn(),
    updateProfile: vi.fn(async () => updateResult),
    refreshRunSchedule: vi.fn(async () => {}),
    regenerateProgram: vi.fn(async () => {}),
  };
  const view = render(
    <ScheduleLayoutSheet open guided profile={profile} {...callbacks} />
  );
  return { ...callbacks, ...view };
}

/** Tuesday from rest to this. */
function setTuesday(type: "Lift" | "Run") {
  fireEvent.click(screen.getByRole("button", { name: "Tuesday: Rest" }));
  fireEvent.click(screen.getByRole("radio", { name: type }));
}
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

/** The profile changes underneath the open sheet. */
function changeProfile(
  callbacks: ReturnType<typeof setup>,
  change: Partial<UserProfile>
) {
  const { rerender, ...rest } = callbacks;
  rerender(
    <ScheduleLayoutSheet
      open
      guided
      profile={{ ...profile, ...change }}
      onClose={rest.onClose}
      onSaved={rest.onSaved}
      updateProfile={rest.updateProfile}
      refreshRunSchedule={rest.refreshRunSchedule}
      regenerateProgram={rest.regenerateProgram}
    />
  );
}
const CHANGED =
  "Your plan changed while this was open. Close it and try again.";

describe("the usual week, changed from the weekly review's reset", () => {
  it("is read over as every week's before anything is written", async () => {
    const callbacks = setup();
    setTuesday("Run");
    // The lift plan stands, and it is reviewed all the same.
    press("Review changes");
    expect(
      screen.getByText("This changes every week, not just this one.")
    ).toBeVisible();
    const rows = within(screen.getByRole("list", { name: "What changes" }))
      .getAllByRole("listitem")
      .map((row) => row.textContent);
    expect(rows).toEqual(["TuesdayRestRun", "Run days01"]);
    expect(callbacks.updateProfile).not.toHaveBeenCalled();
    press("Save changes");
    await waitFor(() => expect(callbacks.onSaved).toHaveBeenCalledOnce());
    expect(callbacks.updateProfile).toHaveBeenCalledWith(
      expect.objectContaining({
        weeklyWorkoutsTarget: 4,
        weeklyRunDaysTarget: 1,
        weekSchedule: expect.arrayContaining([{ day: 2, type: "run" }]),
      })
    );
    expect(callbacks.onClose).toHaveBeenCalledOnce();
  });

  it("confirms a rebuild on the same page", async () => {
    const callbacks = setup();
    setTuesday("Lift");
    press("Review changes");
    expect(screen.getByText("Rebuilding can’t be undone.")).toBeVisible();
    expect(callbacks.regenerateProgram).not.toHaveBeenCalled();
    press("Save and rebuild");
    await waitFor(() => expect(callbacks.onSaved).toHaveBeenCalledOnce());
    expect(callbacks.regenerateProgram).toHaveBeenCalledWith(
      undefined,
      5,
      expect.objectContaining({
        weekSchedule: expect.arrayContaining([{ day: 2, type: "lift" }]),
      })
    );
  });

  it("blocks a save when the plan changes while it is open", () => {
    const callbacks = setup();
    setTuesday("Run");
    press("Review changes");
    changeProfile(callbacks, { weeklyRunDaysTarget: 2 });
    expect(screen.getByText(CHANGED)).toBeVisible();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(callbacks.updateProfile).not.toHaveBeenCalled();
  });

  it("blocks a rebuild the same way", () => {
    const callbacks = setup();
    setTuesday("Lift");
    press("Review changes");
    changeProfile(callbacks, { weeklyRunDaysTarget: 2 });
    const save = screen.getByRole("button", { name: "Save and rebuild" });
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(callbacks.regenerateProgram).not.toHaveBeenCalled();
    expect(callbacks.onSaved).not.toHaveBeenCalled();
  });

  it("does not carry a draft into another account with the same week", () => {
    const callbacks = setup();
    setTuesday("Run");
    changeProfile(callbacks, { uid: "u2" });
    expect(screen.getByText(CHANGED)).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Review changes" })
    ).toBeDisabled();
    expect(callbacks.updateProfile).not.toHaveBeenCalled();
  });

  it("keeps a failed save on the review without claiming it is done", async () => {
    const callbacks = setup({ ok: false, error: new Error("unavailable") });
    setTuesday("Run");
    press("Review changes");
    press("Save changes");
    await waitFor(() => expect(callbacks.updateProfile).toHaveBeenCalledOnce());
    expect(callbacks.onSaved).not.toHaveBeenCalled();
    expect(callbacks.onClose).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled()
    );
  });
});
