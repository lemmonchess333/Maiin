import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { restoreRealTimers } from "@/test/fakeTimers";
import { traceBoot } from "@/lib/bootTrace";
import BootStallNotice, { BOOT_STALL_MS } from "../BootStallNotice";

afterEach(async () => {
  await restoreRealTimers();
});

it("says nothing while starting is quick", async () => {
  vi.useFakeTimers();
  traceBoot("App code started");
  render(<BootStallNotice />);
  await act(async () => {
    vi.advanceTimersByTime(BOOT_STALL_MS - 1);
  });
  expect(screen.queryByText("Tropos is taking a while to start")).toBeNull();
});

it("offers to try again once starting has taken too long, without the steps", async () => {
  vi.useFakeTimers();
  traceBoot("Waiting for sign-in to answer");
  render(<BootStallNotice />);
  await act(async () => {
    vi.advanceTimersByTime(BOOT_STALL_MS);
  });
  expect(
    screen.getByText("Tropos is taking a while to start")
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  // What the app did is for us, not for the person waiting.
  expect(screen.queryByText(/Waiting for sign-in to answer/)).toBeNull();
});
