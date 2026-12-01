import { act, cleanup, renderHook } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { useWidgetLinkNavigation } from "../useWidgetLinkNavigation";

const h = vi.hoisted(() => ({
  callbacks: [] as ((route: string) => void)[],
  stop: vi.fn(),
}));
vi.mock("@/lib/platform", () => ({ isNativePlatform: () => true }));
vi.mock("@/lib/widgetLinks", () => ({
  listenForWidgetLinks: async (callback: (route: string) => void) => {
    h.callbacks.push(callback);
    return h.stop;
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));

const wrapper = ({ children }: { children: ReactNode }) => (
  <MemoryRouter initialEntries={["/"]}>{children}</MemoryRouter>
);

beforeEach(() => {
  h.callbacks = [];
  h.stop.mockClear();
});
afterEach(cleanup);

function useFixture({ ready }: { ready: boolean }) {
  useWidgetLinkNavigation(ready);
  const location = useLocation();
  return location.pathname + location.search;
}

describe("useWidgetLinkNavigation", () => {
  it("holds a cold-start widget link across ready transitions without tearing down the listener", async () => {
    const { result, rerender, unmount } = renderHook(useFixture, {
      wrapper,
      initialProps: { ready: false },
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(h.callbacks).toHaveLength(1);
    act(() => {
      h.callbacks[0]?.("/program?day=2&tab=lift");
    });
    expect(result.current).toBe("/");
    rerender({ ready: true });
    expect(result.current).toBe("/program?day=2&tab=lift");
    expect(h.callbacks).toHaveLength(1);
    expect(h.stop).not.toHaveBeenCalled();
    unmount();
    expect(h.stop).toHaveBeenCalledOnce();
  });
});
