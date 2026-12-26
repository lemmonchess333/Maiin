/**
 * The line at the top while something is not in the account yet. What the
 * sheet behind it does with a real failed save is
 * `Layout.mealSync.test.tsx`'s; this is when the line shows and what it says.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const queue = vi.hoisted(() => ({
  counts: {} as Record<string, [number, number, number]>,
  plan: {} as Record<string, number>,
  listeners: new Set<() => void>(),
}));
vi.mock("@/lib/offlineQueue", () => ({
  unsyncedCounts: (uid: string) => {
    const [waiting, failed, refused] = queue.counts[uid] ?? [0, 0, 0];
    return { waiting, failed, refused };
  },
  queuedWritesVersion: () => 0,
  subscribeQueuedWrites: (listener: () => void) => {
    queue.listeners.add(listener);
    return () => queue.listeners.delete(listener);
  },
}));
vi.mock("@/features/program/commandOutbox", () => ({
  outboxLength: (uid: string) => queue.plan[uid] ?? 0,
  commandOutboxVersion: () => 0,
  subscribeCommandOutbox: () => () => {},
}));
vi.mock("@/components/UnsyncedSheet", () => ({
  default: ({ uid }: { uid: string }) => <div role="dialog">{uid}</div>,
}));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("framer-motion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("framer-motion")>()),
  // What it says is the subject, not the exit animation's final frame.
  AnimatePresence: ({ children }: PropsWithChildren) => children,
}));

import { restoreRealTimers } from "@/test/fakeTimers";
import SyncLine from "../SyncLine";

const line = () => document.querySelector(".sync-line-host")!;
function set(waiting: number, failed = 0, refused = 0, uid = "a") {
  queue.counts[uid] = [waiting, failed, refused];
  act(() => queue.listeners.forEach((listener) => listener()));
}
function setNetwork(online: boolean) {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: online,
  });
  act(() => window.dispatchEvent(new Event(online ? "online" : "offline")));
}
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const draw = (uid: string | null = "a") =>
  render(<SyncLine uid={uid} />);

beforeEach(() => {
  vi.useFakeTimers();
  queue.counts = {};
  queue.plan = {};
  setNetwork(true);
});
afterEach(async () => {
  await restoreRealTimers();
  cleanup();
  setNetwork(true);
});

describe("SyncLine", () => {
  it("says nothing of a change that syncs within two seconds", () => {
    draw();
    set(1);
    pass(1999);
    expect(line()).toBeEmptyDOMElement();
    set(0);
    pass(5000);
    expect(line()).toBeEmptyDOMElement();
  });

  it("names one still waiting after two, clears when it syncs, and starts again for the next", () => {
    draw();
    set(1);
    pass(2000);
    expect(line()).toHaveTextContent("Syncing 1 change · saved on this phone");
    set(0);
    expect(line()).toBeEmptyDOMElement();
    set(2);
    expect(line()).toBeEmptyDOMElement();
    pass(2000);
    expect(line()).toHaveTextContent("Syncing 2 changes");
  });

  it("says at once what is saved on the phone when there is no connection, and keeps it on the way back", () => {
    draw();
    set(2);
    expect(line()).toBeEmptyDOMElement();
    setNetwork(false);
    expect(line()).toHaveTextContent("Offline · 2 saved on this phone");
    setNetwork(true);
    expect(line()).toHaveTextContent("Syncing 2 changes · saved on this phone");
    pass(5000);
    expect(line()).toHaveTextContent("Syncing 2 changes");
  });

  it("says only that there is no connection when nothing waits, with nothing to open, then that it is back", () => {
    draw();
    setNetwork(false);
    expect(line()).toHaveTextContent(/^Offline$/);
    expect(screen.queryByRole("button")).toBeNull();
    setNetwork(true);
    expect(line()).toHaveTextContent(/^Back online$/);
    expect(screen.queryByRole("button")).toBeNull();
    pass(4000);
    expect(line()).toBeEmptyDOMElement();
  });

  it("says a save that failed at once, before what is only waiting, refused ones with it", () => {
    draw();
    set(3, 1, 1);
    expect(line()).toHaveTextContent("2 couldn’t sync · saved on this phone");
  });

  it("counts the plan's own changes with the rest", () => {
    queue.plan.a = 1;
    draw();
    set(1);
    pass(2000);
    expect(line()).toHaveTextContent("Syncing 2 changes");
  });

  it("is only ever this account's, and so is what it opens", async () => {
    queue.counts = { a: [0, 1, 0], b: [0, 0, 0] };
    const view = draw();
    fireEvent.click(screen.getByRole("button", { name: /1 couldn’t sync/ }));
    vi.useRealTimers();
    expect(await screen.findByRole("dialog")).toHaveTextContent("a");
    view.rerender(<SyncLine uid="b" />);
    expect(line()).toBeEmptyDOMElement();
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(<SyncLine uid={null} />);
    expect(line()).toBeEmptyDOMElement();
  });
});
