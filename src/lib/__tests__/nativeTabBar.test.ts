// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The iPhone's own tab bar is set up once, from the page, and the web's
 * bar stays whenever it cannot be: on the web, on Android, in a build
 * without the plugin, or for a tab with no icon in the app.
 */

const platform = vi.hoisted(() => ({ native: false, name: "web" }));
const bar = vi.hoisted(() => ({
  configure: vi.fn<(o: unknown) => Promise<{ size?: number }>>(),
  setState: vi.fn(async () => {}),
  sizeListeners: [] as ((e: { size?: unknown }) => void)[],
}));
const registered = vi.hoisted(() => [] as string[]);

vi.mock("../platform", () => ({ isNativePlatform: () => platform.native }));
vi.mock("@capacitor/core", async () => {
  const { capacitorPlugin } = await import("@/test/capacitorPlugin");
  return {
    Capacitor: { getPlatform: () => platform.name },
    registerPlugin: (name: string) => {
      registered.push(name);
      return capacitorPlugin({
        configure: bar.configure,
        setState: bar.setState,
        addListener: async (
          event: string,
          cb: (e: { size?: unknown }) => void
        ) => {
          if (event === "sizeChange") bar.sizeListeners.push(cb);
          return { remove: async () => {} };
        },
      });
    },
  };
});

import {
  NATIVE_TAB_BAR_SIZE,
  __resetNativeTabBarForTests,
  nativeTabBarStatus,
  setUpNativeTabBar,
  troposTabBar,
  watchNativeTabBarStatus,
} from "../nativeTabBar";
import { nativeTabBarState, placeCovered } from "../nativeTabBarState";

const TABS = [
  { id: "/", label: "Home", icon: "TabHome" },
  { id: "/social", label: "Social", icon: "TabSocial" },
];
const size = () =>
  document.documentElement.style.getPropertyValue(NATIVE_TAB_BAR_SIZE);

function onIphone() {
  platform.native = true;
  platform.name = "ios";
}

beforeEach(() => {
  __resetNativeTabBarForTests();
  platform.native = false;
  platform.name = "web";
  bar.configure.mockReset();
  bar.setState.mockClear();
  bar.sizeListeners.length = 0;
  registered.length = 0;
  document.documentElement.style.removeProperty(NATIVE_TAB_BAR_SIZE);
});

afterEach(() => __resetNativeTabBarForTests());

describe("which tab bar the app draws", () => {
  it("is the web's on the web, with no plugin asked for", async () => {
    expect(troposTabBar()).toBeNull();
    expect(nativeTabBarStatus()).toBe("web");
    await expect(setUpNativeTabBar(TABS)).resolves.toBe("web");
    expect(registered).toEqual([]);
  });

  it("is the web's on Android, which has no such plugin", async () => {
    platform.native = true;
    platform.name = "android";
    expect(nativeTabBarStatus()).toBe("web");
    await expect(setUpNativeTabBar(TABS)).resolves.toBe("web");
  });

  it("is the iPhone's once the plugin has set it up, with its height on the page", async () => {
    onIphone();
    bar.configure.mockResolvedValue({ size: 62 });
    expect(nativeTabBarStatus()).toBe("pending");
    const seen: string[] = [];
    watchNativeTabBarStatus(() => seen.push(nativeTabBarStatus()));

    await expect(setUpNativeTabBar(TABS)).resolves.toBe("native");
    expect(registered).toEqual(["TroposTabBar"]);
    expect(bar.configure).toHaveBeenCalledWith({ tabs: TABS });
    expect(nativeTabBarStatus()).toBe("native");
    expect(seen).toEqual(["native"]);
    expect(size()).toBe("62px");

    // The bar laid out again (rotation, a new safe area): the page follows.
    bar.sizeListeners.forEach((listener) => listener({ size: 83 }));
    expect(size()).toBe("83px");
    // Nothing that is not a height changes it.
    bar.sizeListeners.forEach((listener) => listener({ size: "big" }));
    bar.sizeListeners.forEach((listener) => listener({ size: 0 }));
    expect(size()).toBe("83px");
  });

  it("sets the bar up once, however many times it is asked", async () => {
    onIphone();
    bar.configure.mockResolvedValue({ size: 62 });
    await Promise.all([setUpNativeTabBar(TABS), setUpNativeTabBar(TABS)]);
    await setUpNativeTabBar(TABS);
    expect(bar.configure).toHaveBeenCalledTimes(1);
  });

  it("stays the web's when the build has no plugin or the bar cannot be drawn", async () => {
    onIphone();
    bar.configure.mockRejectedValue(new Error("not implemented"));
    await expect(setUpNativeTabBar(TABS)).resolves.toBe("web");
    expect(nativeTabBarStatus()).toBe("web");
    expect(size()).toBe("");
  });

  it("stays the web's when a tab has no icon in the app, without asking the plugin", async () => {
    onIphone();
    await expect(
      setUpNativeTabBar([
        ...TABS,
        { id: "/new", label: "New", icon: undefined },
      ])
    ).resolves.toBe("web");
    expect(bar.configure).not.toHaveBeenCalled();
  });
});

describe("what the bar shows", () => {
  const base = {
    hidden: false,
    covered: false,
    activeTab: "/program" as const,
    socialDot: null,
    dark: true,
    animated: true,
  };

  it("shows with the open tab lit", () => {
    expect(nativeTabBarState(base)).toEqual({
      visible: true,
      selected: "/program",
      dots: {},
      dark: true,
      animated: true,
    });
  });

  it("steps aside on a screen with no tab bar, and under a sheet or dialog", () => {
    expect(nativeTabBarState({ ...base, hidden: true }).visible).toBe(false);
    expect(nativeTabBarState({ ...base, covered: true }).visible).toBe(false);
  });

  it("lights no tab on a page that belongs to none", () => {
    expect(nativeTabBarState({ ...base, activeTab: null }).selected).toBeNull();
  });

  it("puts Social's dot on with what VoiceOver says for it", () => {
    expect(
      nativeTabBarState({ ...base, socialDot: "Social, new activity" }).dots
    ).toEqual({ "/social": "Social, new activity" });
  });
});

describe("whether something is over the bar's place", () => {
  function placeAt(rect: Partial<DOMRect>) {
    const place = document.createElement("div");
    place.getBoundingClientRect = () =>
      ({ left: 0, top: 760, width: 393, height: 92, ...rect }) as DOMRect;
    return place;
  }

  it("is not when the place is the topmost thing across it", () => {
    const place = placeAt({});
    const points: [number, number][] = [];
    expect(
      placeCovered(place, (x, y) => {
        points.push([x, y]);
        return place;
      })
    ).toBe(false);
    // Three points across the bar, inside its top 20 px.
    expect(points.map(([x]) => Math.round(x))).toEqual([79, 197, 314]);
    expect(points.every(([, y]) => y === 780)).toBe(true);
  });

  it("is when a sheet's scrim or a full-screen view is topmost anywhere across it", () => {
    const place = placeAt({});
    const scrim = document.createElement("div");
    expect(placeCovered(place, () => scrim)).toBe(true);
    expect(placeCovered(place, (x) => (x > 300 ? scrim : place))).toBe(true);
  });

  it("is not for a point off the screen, or a place with no size", () => {
    expect(placeCovered(placeAt({}), () => null)).toBe(false);
    const scrim = document.createElement("div");
    expect(placeCovered(placeAt({ height: 0 }), () => scrim)).toBe(false);
  });
});
