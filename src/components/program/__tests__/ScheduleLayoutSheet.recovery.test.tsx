import { useState } from "react";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  within,
  act,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ScheduleLayoutSheet from "../ScheduleLayoutSheet";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";

afterEach(cleanup);

const profile = {
  uid: "audit",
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

function setup(
  result: UpdateProfileResult = { ok: true },
  of: UserProfile = profile
) {
  const updateProfile = vi.fn(
    async (_data: Partial<UserProfile>): Promise<UpdateProfileResult> => result
  );
  const regenerateProgram = vi.fn(async () => {});
  const onClose = vi.fn();
  function Host() {
    const [open, setOpen] = useState(true);
    return (
      <ScheduleLayoutSheet
        open={open}
        profile={of}
        onClose={() => {
          onClose();
          setOpen(false);
        }}
        updateProfile={updateProfile}
        regenerateProgram={regenerateProgram}
        refreshRunSchedule={async () => {}}
      />
    );
  }
  render(<Host />);
  return { updateProfile, regenerateProgram, onClose };
}

/** Chooses a day, then what it is. */
function setDay(day: string, type: "Rest" | "Lift" | "Run" | "Both") {
  fireEvent.click(
    screen.getByRole("button", { name: new RegExp(`^${day}: `) })
  );
  fireEvent.click(screen.getByRole("radio", { name: type }));
}
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

describe("Your week, saving", () => {
  it("explains the lift-day limit and keeps the draft to correct", async () => {
    const callbacks = setup();
    for (const day of ["Sunday", "Tuesday", "Saturday"]) setDay(day, "Lift");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Plans hold up to six lift days. Make one a run or a rest."
    );
    expect(
      screen.getByRole("button", { name: "Review changes" })
    ).toBeDisabled();
    expect(callbacks.updateProfile).not.toHaveBeenCalled();
    expect(callbacks.regenerateProgram).not.toHaveBeenCalled();

    setDay("Saturday", "Run");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.getByText("Six lift days need a new lift plan.")
    ).toBeInTheDocument();
    press("Review changes");
    expect(
      screen.getByRole("button", { name: "Save and rebuild" })
    ).toBeEnabled();
    expect(callbacks.updateProfile).not.toHaveBeenCalled();
  });

  it("a week already over the limit still closes, unchanged", () => {
    const over = {
      ...profile,
      weekSchedule: profile.weekSchedule!.map((d) => ({ ...d, type: "lift" })),
    } as UserProfile;
    const callbacks = setup(undefined, over);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    press("Done");
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
    expect(callbacks.updateProfile).not.toHaveBeenCalled();
  });

  it("shows what changes, and writes nothing until it is saved", async () => {
    const callbacks = setup();
    setDay("Tuesday", "Lift");
    press("Review changes");
    expect(screen.getByRole("dialog", { name: "Your new week" })).toBeVisible();
    const rows = within(screen.getByRole("list", { name: "What changes" }))
      .getAllByRole("listitem")
      .map((row) => row.textContent);
    expect(rows).toEqual([
      "TuesdayRestLift",
      "Lift days45",
      "Lift planUpper / LowerPush / Pull / Legs + Upper / Lower",
    ]);
    expect(screen.getByText("Rebuilding can’t be undone.")).toBeVisible();
    expect(callbacks.onClose).not.toHaveBeenCalled();
    expect(callbacks.regenerateProgram).not.toHaveBeenCalled();
    press("Save and rebuild");
    await waitFor(() => expect(callbacks.onClose).toHaveBeenCalledTimes(1));
    expect(callbacks.regenerateProgram).toHaveBeenCalledWith(
      undefined,
      5,
      expect.objectContaining({
        weekSchedule: expect.arrayContaining([{ day: 2, type: "lift" }]),
        profileUpdates: expect.objectContaining({ weeklyWorkoutsTarget: 5 }),
      })
    );
    expect(callbacks.updateProfile).not.toHaveBeenCalled();
  });

  it("goes back from the review with the draft as it was", () => {
    const callbacks = setup();
    setDay("Tuesday", "Lift");
    press("Review changes");
    press("Back to your week");
    expect(screen.getByRole("dialog", { name: "Your week" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Tuesday: Lift" })).toBeVisible();
    // And on to the review again: the question is asked afresh.
    press("Review changes");
    press("Keep current week");
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
    expect(callbacks.regenerateProgram).not.toHaveBeenCalled();
  });

  it("names the plan once when a new number of days keeps its name", () => {
    // Two lift days and three are both Full Body, built differently.
    const two = {
      ...profile,
      weeklyWorkoutsTarget: 2,
      weekSchedule: profile.weekSchedule!.map((d) =>
        d.day > 3 ? { ...d, type: "rest" } : d
      ),
    } as UserProfile;
    setup(undefined, two);
    setDay("Friday", "Lift");
    press("Review changes");
    expect(screen.getByText("New Full Body")).toBeVisible();
  });

  it("keeps a failed save editable and retries the same week", async () => {
    const callbacks = setup({
      ok: false,
      error: new Error("permission-denied"),
    });
    setDay("Tuesday", "Run");
    press("Save changes");
    await waitFor(() =>
      expect(callbacks.updateProfile).toHaveBeenCalledTimes(1)
    );
    expect(callbacks.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Tuesday: Run" })).toBeVisible();
    callbacks.updateProfile.mockResolvedValue({ ok: true });
    const again = screen.getByRole("button", { name: "Save changes" });
    await waitFor(() => expect(again).toBeEnabled());
    fireEvent.click(again);
    await waitFor(() => expect(callbacks.onClose).toHaveBeenCalledTimes(1));
    expect(callbacks.updateProfile.mock.calls[1][0]).toEqual(
      callbacks.updateProfile.mock.calls[0][0]
    );
  });

  it("stays on the review when the rebuild fails, and tries again", async () => {
    const callbacks = setup();
    callbacks.regenerateProgram.mockRejectedValueOnce(new Error("unavailable"));
    setDay("Tuesday", "Lift");
    press("Review changes");
    press("Save and rebuild");
    await waitFor(() =>
      expect(callbacks.regenerateProgram).toHaveBeenCalledTimes(1)
    );
    expect(callbacks.onClose).not.toHaveBeenCalled();
    const again = screen.getByRole("button", { name: "Save and rebuild" });
    await waitFor(() => expect(again).toBeEnabled());
    fireEvent.click(again);
    await waitFor(() => expect(callbacks.onClose).toHaveBeenCalledTimes(1));
    expect(callbacks.regenerateProgram).toHaveBeenCalledTimes(2);
  });

  it("holds the week still while it saves, and writes once", async () => {
    const callbacks = setup();
    let resolve!: (value: UpdateProfileResult) => void;
    callbacks.updateProfile.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        })
    );
    setDay("Tuesday", "Run");
    const save = screen.getByRole("button", { name: "Save changes" });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(callbacks.updateProfile).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Tuesday: Run" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Rest" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Close sheet" })).toBeNull();
    await act(async () => resolve({ ok: true }));
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
  });

  it("asks before changes are dropped, however it was opened", () => {
    const callbacks = setup();
    setDay("Tuesday", "Run");
    press("Close sheet");
    const ask = screen.getByRole("alertdialog", {
      name: "Discard your changes?",
    });
    fireEvent.click(within(ask).getByRole("button", { name: "Keep editing" }));
    expect(screen.getByRole("button", { name: "Tuesday: Run" })).toBeVisible();
    expect(callbacks.onClose).not.toHaveBeenCalled();
    press("Close sheet");
    press("Discard changes");
    expect(callbacks.onClose).toHaveBeenCalledTimes(1);
    expect(callbacks.updateProfile).not.toHaveBeenCalled();
  });
});
