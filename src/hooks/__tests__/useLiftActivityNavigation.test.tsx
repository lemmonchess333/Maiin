import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { useWidgetLinkNavigation } from "../useWidgetLinkNavigation";
import { useWorkoutDraft } from "../useWorkoutDraft";
import {
  LIFT_ACTIVITY_LINK,
  listenForLiftTap,
  markLiftSession,
  returningToLift,
} from "@/lib/liftActivityLink";
import { __resetWidgetLinksForTests } from "@/lib/widgetLinks";

const h = vi.hoisted(() => ({
  open: undefined as ((event: { url: string }) => void) | undefined,
  launch: vi.fn(),
}));
vi.mock("@/lib/platform", () => ({ isNativePlatform: () => true }));
vi.mock("@capacitor/app", () => ({
  App: {
    addListener: async (_event: string, cb: typeof h.open) => {
      h.open = cb;
      return {
        remove: async () => {
          h.open = undefined;
        },
      };
    },
    getLaunchUrl: h.launch,
  },
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <MemoryRouter initialEntries={["/"]}>{children}</MemoryRouter>
);

function usePage(ready: boolean) {
  useWidgetLinkNavigation(ready, ready ? "alice" : null);
  const location = useLocation();
  return location.pathname + location.search;
}

beforeEach(() => {
  __resetWidgetLinksForTests();
  localStorage.clear();
  h.launch.mockReset().mockResolvedValue({ url: LIFT_ACTIVITY_LINK });
});
afterEach(cleanup);

function saveDraft(completionPending = false) {
  const { result } = renderHook(() =>
    useWorkoutDraft("alice", 2, "v1|programme|e1|d2|Legs|squatx2")
  );
  result.current.save({
    completionId: "session-id",
    completionCommandId: "session-id",
    completionPending,
    dayIndex: 2,
    dayName: "Legs",
    exerciseNotes: {},
    elapsedSeconds: 100,
    currentExIndex: 0,
    setLogs: [[{ weight: 60, reps: 8, completed: true, type: "working" }]],
  });
}

describe("Live Activity return after iOS launches the app", () => {
  it("waits for sign-in, then resumes only the matching workout, once", async () => {
    saveDraft();
    localStorage.setItem("tropos.liftActivity:alice", "session-id");
    const { result, rerender, unmount } = renderHook(usePage, {
      wrapper,
      initialProps: false,
    });
    await waitFor(() => expect(h.launch).toHaveBeenCalledOnce());
    expect(result.current).toBe("/");
    rerender(true);
    await waitFor(() => expect(result.current).toBe("/program?day=2&resume=1"));
    expect(returningToLift("alice", "session-id")).toBe(true);
    expect(returningToLift("bob", "session-id")).toBe(false);
    expect(returningToLift("alice", "another")).toBe(false);
    const end = markLiftSession("alice", "session-id");
    expect(returningToLift("alice", "session-id")).toBe(false);
    end?.();
    expect(localStorage.getItem("tropos.liftActivity:alice")).toBeNull();
    unmount();
    await act(async () => {
      renderHook(usePage, { wrapper, initialProps: true });
    });
    expect(h.launch).toHaveBeenCalledOnce();
  });

  it.each([
    ["another account", "bob", "session-id", false],
    ["another workout", "alice", "other", false],
    ["already finished", "alice", "session-id", true],
  ] as const)("does not open a draft for %s", async (_, uid, id, pending) => {
    saveDraft(pending);
    localStorage.setItem("tropos.liftActivity:" + uid, id);
    const { result } = renderHook(usePage, { wrapper, initialProps: true });
    await waitFor(() => expect(h.launch).toHaveBeenCalledOnce());
    await act(async () => {});
    expect(result.current).toBe("/");
    expect(returningToLift("alice", "session-id")).toBe(false);
  });

  it("lets a warm tap open a mounted dial without navigating or replaying the launch", async () => {
    let finishLaunch!: (value: { url: string }) => void;
    h.launch.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishLaunch = resolve;
        })
    );
    const end = markLiftSession("alice", "session-id");
    const open = vi.fn();
    const unsubscribe = listenForLiftTap(open);
    const { result } = renderHook(usePage, { wrapper, initialProps: true });
    await waitFor(() => expect(h.launch).toHaveBeenCalledOnce());
    await act(async () => {
      h.open?.({ url: LIFT_ACTIVITY_LINK + "&day=3" });
    });
    expect(open).not.toHaveBeenCalled();
    await act(async () => {
      h.open?.({ url: LIFT_ACTIVITY_LINK });
      finishLaunch({ url: LIFT_ACTIVITY_LINK });
    });
    expect(open).toHaveBeenCalledOnce();
    expect(result.current).toBe("/");
    unsubscribe?.();
    end?.();
  });
});
