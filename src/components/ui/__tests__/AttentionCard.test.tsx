/**
 * The card that waits for the person: there only while something waits, a
 * tick when it comes right in front of them, and no news for a page opened
 * on a phone where all is well.
 */
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Bell } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { restoreRealTimers } from "@/test/fakeTimers";

const felt = vi.hoisted(() => vi.fn());
vi.mock("@/lib/haptic", () => ({ haptic: felt }));

import AttentionCard, { type AttentionState } from "../AttentionCard";

const card = (state: AttentionState) => (
  <AttentionCard
    state={state}
    icon={Bell}
    title="Reminders on hold"
    detail="Your reminder times are saved."
    doneTitle="Reminders are back on"
    doneDetail="Next: dinner at 18:30"
    actions={<button type="button">Open iPhone Settings</button>}
  >
    Notifications are off for Tropos on this iPhone.
  </AttentionCard>
);

beforeEach(() => {
  felt.mockClear();
  vi.useFakeTimers();
});
afterEach(async () => {
  cleanup();
  await restoreRealTimers();
});

describe("AttentionCard", () => {
  it("says what is waiting, why, and what to tap", () => {
    render(card("waiting"));
    expect(screen.getByText("Reminders on hold")).toBeInTheDocument();
    expect(
      screen.getByText("Notifications are off for Tropos on this iPhone.")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open iPhone Settings" })
    ).toBeInTheDocument();
    expect(felt).not.toHaveBeenCalled();
  });

  it("ticks once when it comes right, then goes", async () => {
    const { rerender } = render(card("waiting"));
    rerender(card("done"));
    expect(screen.getByText("Reminders are back on")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(felt).toHaveBeenCalledExactlyOnceWith("success");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    // The fold itself is framer's, on the real clock.
    await restoreRealTimers();
    await waitFor(() =>
      expect(screen.queryByText("Reminders are back on")).toBeNull()
    );
  });

  it("has no news on a page that opens with all well, and none when the reason went away", async () => {
    const { rerender } = render(card("done"));
    expect(screen.queryByText("Reminders are back on")).toBeNull();
    rerender(card("waiting"));
    rerender(card("none"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(screen.queryByText(/Reminders/)).toBeNull();
    expect(felt).not.toHaveBeenCalled();
  });
});
