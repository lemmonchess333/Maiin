/**
 * The iPhone's own tab bar, driven from the page. The bar draws what the
 * page sends it and sends taps back; these hold the page's half: what it
 * sends for each screen, what a tap does, and that the bar steps aside
 * when a sheet covers its place and goes when the screen has no tabs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const bar = vi.hoisted(() => ({
  setState: vi.fn(async (_state: unknown) => {}),
  taps: [] as ((e: { id?: unknown }) => void)[],
  removed: 0,
}));
const telemetry = vi.hoisted(() => ({ starts: [] as unknown[][] }));

vi.mock("@/lib/nativeTabBar", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/nativeTabBar")>();
  const { capacitorPlugin } = await import("@/test/capacitorPlugin");
  const plugin = capacitorPlugin({
    setState: bar.setState,
    addListener: async (event: string, cb: (e: { id?: unknown }) => void) => {
      if (event === "tabTap") bar.taps.push(cb);
      return {
        remove: async () => {
          bar.removed += 1;
        },
      };
    },
  });
  return { ...actual, troposTabBar: () => plugin };
});
vi.mock("@/lib/preloadTab", () => ({ preloadTab: vi.fn() }));
vi.mock("@/lib/perfTelemetry", () => ({
  markTabSwitchStart: (...args: unknown[]) => telemetry.starts.push(args),
}));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));

import NativeTabBar from "@/components/NativeTabBar";
import { NATIVE_TAB_BAR_ATTRIBUTE } from "@/lib/nativeTabBar";
import { tabBarTapWentTo } from "@/lib/tabBarTap";
import { SOCIAL_TAB_RETAP_EVENT } from "@/lib/tabRetap";
import {
  HomeTabIcon,
  SocialTabIcon,
  TrainTabIcon,
} from "@/components/icons/TabIcons";

const TABS = [
  { to: "/", icon: HomeTabIcon, label: "Home" },
  { to: "/program", icon: TrainTabIcon, label: "Train" },
  { to: "/social", icon: SocialTabIcon, label: "Social" },
];

const seen = { where: "" };
function Where() {
  const location = useLocation();
  useEffect(() => {
    seen.where = `${location.pathname}${location.search}`;
  });
  return null;
}

function Shell({ hidden, dot }: { hidden: boolean; dot: boolean }) {
  const location = useLocation();
  return (
    <>
      <Where />
      <NativeTabBar
        tabs={TABS}
        pathname={location.pathname}
        search={location.search}
        socialNewActivity={dot}
        hidden={hidden}
      />
    </>
  );
}

function renderAt(
  path: string,
  opts: { hidden?: boolean; dot?: boolean } = {}
) {
  const ui = (hidden: boolean, dot: boolean) => (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="*" element={<Shell hidden={hidden} dot={dot} />} />
      </Routes>
    </MemoryRouter>
  );
  const view = render(ui(opts.hidden ?? false, opts.dot ?? false));
  return {
    ...view,
    rerenderWith: (next: { hidden?: boolean; dot?: boolean }) =>
      view.rerender(ui(next.hidden ?? false, next.dot ?? false)),
  };
}

const lastState = () =>
  bar.setState.mock.calls.at(-1)?.[0] as Record<string, unknown> | undefined;
const tap = async (id: string) => {
  await act(async () => {
    bar.taps.forEach((listener) => listener({ id }));
  });
};

let rafQueue: FrameRequestCallback[] = [];
const flushFrames = async () => {
  await act(async () => {
    const queued = rafQueue;
    rafQueue = [];
    queued.forEach((cb) => cb(0));
  });
};

beforeEach(() => {
  bar.setState.mockClear();
  bar.taps.length = 0;
  bar.removed = 0;
  telemetry.starts.length = 0;
  seen.where = "";
  rafQueue = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    rafQueue.push(cb);
    return rafQueue.length;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
});

describe("the iPhone's tab bar, from the page", () => {
  it("shows at once with the open tab lit, and the page leaves its room", async () => {
    renderAt("/program/plan");
    await act(async () => {});
    expect(
      document.documentElement.hasAttribute(NATIVE_TAB_BAR_ATTRIBUTE)
    ).toBe(true);
    expect(bar.setState).toHaveBeenCalledTimes(1);
    expect(lastState()).toEqual({
      visible: true,
      selected: "/program",
      dots: {},
      dark: false,
      animated: false,
    });
    // The place the web's bar held, for a guide card to stay above.
    expect(document.querySelector("[data-tab-bar]")).not.toBeNull();
  });

  it("puts the dot on Social, named for VoiceOver", async () => {
    const view = renderAt("/");
    await act(async () => {});
    view.rerenderWith({ dot: true });
    await act(async () => {});
    expect(lastState()).toMatchObject({
      dots: { "/social": "Social, new activity" },
      animated: true,
    });
  });

  it("goes on a screen with no tabs, leaving the page no place to hold", async () => {
    const view = renderAt("/program");
    await act(async () => {});
    view.rerenderWith({ hidden: true });
    await act(async () => {});
    expect(lastState()).toMatchObject({ visible: false, animated: true });
    expect(document.querySelector("[data-tab-bar]")).toBeNull();
  });

  it("goes when the screen with tabs does (signed out, the run screen)", async () => {
    const view = renderAt("/");
    await act(async () => {});
    view.unmount();
    await act(async () => {});
    expect(lastState()).toMatchObject({ visible: false, animated: false });
    expect(
      document.documentElement.hasAttribute(NATIVE_TAB_BAR_ATTRIBUTE)
    ).toBe(false);
    expect(bar.removed).toBe(1);
  });

  it("opens a tab that is tapped, timing the switch", async () => {
    renderAt("/");
    await act(async () => {});
    await tap("/social");
    expect(seen.where).toBe("/social");
    // VoiceOver is on the bar, and stays there (RouteFocus).
    expect(tabBarTapWentTo("/social")).toBe(true);
    expect(telemetry.starts).toEqual([["/", "/social"]]);
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("takes the open tab back to its top, and Social refreshes", async () => {
    const refreshed = vi.fn();
    window.addEventListener(SOCIAL_TAB_RETAP_EVENT, refreshed);
    renderAt("/social");
    await act(async () => {});
    await tap("/social");
    expect(seen.where).toBe("/social");
    expect(window.scrollTo).toHaveBeenCalledWith({
      top: 0,
      behavior: "instant",
    });
    expect(refreshed).toHaveBeenCalledTimes(1);
    expect(telemetry.starts).toEqual([]);
    window.removeEventListener(SOCIAL_TAB_RETAP_EVENT, refreshed);
  });

  it("goes back to a tab's own page from a page under it", async () => {
    renderAt("/program/plan");
    await act(async () => {});
    await tap("/program");
    expect(seen.where).toBe("/program");
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("ignores a tap it cannot read", async () => {
    renderAt("/");
    await act(async () => {});
    await act(async () => {
      bar.taps.forEach((listener) => listener({ id: 3 }));
    });
    expect(seen.where).toBe("/");
  });

  it("steps aside while a sheet covers its place, and comes back when it closes", async () => {
    let over: Element | null = null;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 760,
      width: 393,
      height: 92,
    } as DOMRect);
    (document as { elementFromPoint?: unknown }).elementFromPoint = () =>
      over ?? document.querySelector("[data-native-tab-bar-place]");
    renderAt("/food");
    await act(async () => {});
    await flushFrames();
    expect(lastState()).toMatchObject({ visible: true, selected: "/food" });

    const sheet = document.createElement("div");
    sheet.setAttribute("role", "dialog");
    await act(async () => {
      over = sheet;
      document.body.appendChild(sheet);
    });
    await flushFrames();
    expect(lastState()).toMatchObject({ visible: false, selected: "/food" });

    await act(async () => {
      over = null;
      sheet.remove();
    });
    await flushFrames();
    expect(lastState()).toMatchObject({ visible: true, selected: "/food" });
  });
});
