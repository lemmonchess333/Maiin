/**
 * A tab that comes back comes back as it was left.
 *
 * Layout keeps a left tab mounted and hidden, and the animation library
 * and the browser both take its return for a new arrival: the water rose
 * from the bottom of its glass and Food's figures went blank on every
 * visit (owner's recording, 31 December 2026). Driven through the real
 * Layout and the real library, since the fix leans on what the library
 * keeps (`keptTabMotion`): an update that moves it fails here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { m } from "framer-motion";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Layout from "../Layout";
import MotionRoot from "../MotionRoot";

vi.mock("@/hooks/useOnlineStatus", () => ({
  useOnlineStatus: () => ({ isOnline: true, wasOffline: false }),
}));
vi.mock("@/hooks/useNotifications", () => ({
  useNotifications: () => ({ unreadCount: 0, markAllSeen: vi.fn() }),
}));
vi.mock("@/lib/offlineQueue", () => ({
  unsyncedCounts: () => ({ waiting: 0, failed: 0, refused: 0 }),
  subscribeQueuedWrites: () => () => {},
}));
vi.mock("@/lib/auth", () => ({
  useUid: () => "u-test",
  useAuth: () => ({ profile: null }),
  useProfileSelector: <T,>(select: (profile: null) => T) => select(null),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/preloadTab", () => ({ preloadTab: vi.fn(), warmTabs: vi.fn() }));
vi.mock("@/hooks/useOnScreenKeyboard", () => ({
  useOnScreenKeyboard: () => false,
}));

const state = { level: 40 };

function Home() {
  return (
    <div>
      <m.div
        data-testid="water"
        initial={{ y: "100%" }}
        animate={{ y: `${state.level}%` }}
        transition={{ duration: 0.02 }}
      />
      <span data-testid="figure">2</span>
    </div>
  );
}

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const open = async (name: string) => {
  fireEvent.click(screen.getAllByRole("link", { name })[0]);
  await wait(0);
};
const heights = (seen: string[]) => {
  const water = screen.getByTestId("water");
  const watch = new MutationObserver(() => seen.push(water.style.transform));
  watch.observe(water, { attributes: true, attributeFilter: ["style"] });
  return watch;
};

describe("a tab that comes back", () => {
  const original = Element.prototype.getAnimations;
  beforeEach(() => {
    state.level = 40;
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });
  afterEach(() => {
    Element.prototype.getAnimations = original;
  });

  const draw = async () => {
    render(
      <MotionRoot>
        <MemoryRouter initialEntries={["/"]}>
          <Routes>
            <Route element={<Layout />}>
              <Route path="/" element={<Home />} />
              <Route path="/food" element={<div>food</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </MotionRoot>
    );
    await wait(120);
    expect(screen.getByTestId("water").style.transform).toBe("translateY(40%)");
  };

  it("does not bring its parts in again", async () => {
    await draw();
    await open("Food");
    const seen: string[] = [];
    const watch = heights(seen);
    await open("Home");
    await wait(120);
    watch.disconnect();
    expect(seen.filter((at) => at.includes("100%"))).toEqual([]);
    expect(screen.getByTestId("water").style.transform).toBe("translateY(40%)");
  });

  it("ends the CSS arrivals that had played, and only those", async () => {
    await draw();
    const figure = screen.getByTestId("figure");
    // jsdom has no `animation` style, so React listens for the old name.
    for (const name of ["animationend", "webkitAnimationEnd"])
      fireEvent(
        figure,
        Object.assign(new Event(name, { bubbles: true }), {
          animationName: "ds-digit-up",
          pseudoElement: "",
        })
      );
    const css = (
      animationName: string,
      pseudoElement: string | null = null
    ) => ({
      animationName,
      effect: { target: figure, pseudoElement },
      finish: vi.fn(),
    });
    const again = css("ds-digit-up");
    const fresh = css("ds-plan-week-fill");
    const pseudo = css("ds-digit-up", "::before");
    const scripted = { effect: { target: figure }, finish: vi.fn() };
    Element.prototype.getAnimations = (() => [
      again,
      fresh,
      pseudo,
      scripted,
    ]) as unknown as typeof original;
    await open("Food");
    again.finish.mockClear();
    await open("Home");
    expect(again.finish).toHaveBeenCalledTimes(1);
    for (const other of [fresh, pseudo, scripted])
      expect(other.finish).not.toHaveBeenCalled();
  });
});
