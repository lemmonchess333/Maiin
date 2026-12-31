/**
 * What the sheet behind the line at the top says, and that it counts as the
 * line does. Its work on the real queue is `Layout.mealSync.test.tsx`'s.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { UnsyncedChange, UnsyncedState } from "@/lib/unsynced";

const world = vi.hoisted(() => ({ isOnline: true, changes: [] as unknown[] }));
vi.mock("@/lib/unsynced", () => ({ unsyncedChanges: () => world.changes }));
vi.mock("@/hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => ({ isOnline: world.isOnline }),
}));
vi.mock("@/lib/auth", () => ({ useProfileSelector: () => "kg" }));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => "km" }));

import UnsyncedSheet from "../UnsyncedSheet";

const change = (title: string, state: UnsyncedState): UnsyncedChange => ({
  key: title,
  kind: "meal",
  title,
  detail: "Today 13:05",
  state,
  count: 1,
});
const open = (...changes: UnsyncedChange[]) => {
  world.changes = changes;
  render(<UnsyncedSheet uid="a" onClose={vi.fn()} />);
};

beforeEach(() => {
  world.isOnline = true;
});
afterEach(cleanup);

it("counts those a retry can send and those it cannot, as the line over it does", () => {
  open(
    change("Salmon and rice", "failed"),
    change("Lentil soup", "failed"),
    change("Overnight oats", "refused"),
    change("Porridge", "waiting")
  );
  expect(screen.getByText("3 changes couldn’t sync")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Discard Overnight oats" })
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

it("says one no retry can save in its own words, and does not offer one", () => {
  open(change("Overnight oats", "refused"));
  expect(screen.getByText("1 change can’t be saved")).toBeInTheDocument();
  expect(
    screen.getByText("Trying again won’t help this one")
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});

it("promises to send them once the phone is back online", () => {
  world.isOnline = false;
  open(change("Porridge", "waiting"), change("Lentil soup", "waiting"));
  expect(screen.getByText("2 changes saved on this phone")).toBeInTheDocument();
  expect(
    screen.getByText("They sync when you’re back online")
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});
