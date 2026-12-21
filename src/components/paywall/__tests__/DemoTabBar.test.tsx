/**
 * The Pro offer's demo draws the tab bar the person's app draws: the
 * iPhone's own on the iPhone (shown, or being set up), the web's on the
 * web and wherever the iPhone's could not be set up.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

const platform = vi.hoisted(() => ({ native: false, name: "web" }));

vi.mock("@/lib/platform", () => ({
  isNativePlatform: () => platform.native,
}));
vi.mock("@capacitor/core", async () => {
  const { capacitorPlugin } = await import("@/test/capacitorPlugin");
  return {
    Capacitor: { getPlatform: () => platform.name },
    registerPlugin: () =>
      capacitorPlugin({
        configure: async () => ({ size: 62 }),
        setState: async () => {},
        addListener: async () => ({ remove: async () => {} }),
      }),
  };
});

import { useTabBarLook } from "@/hooks/useNativeTabBar";
import {
  __resetNativeTabBarForTests,
  setUpNativeTabBar,
} from "@/lib/nativeTabBar";
import DemoTabBar from "../DemoTabBar";

function AppDemoBar() {
  return <DemoTabBar look={useTabBarLook()} active="Food" />;
}

function drawnLook(container: HTMLElement): string | null {
  return (
    container
      .querySelector("[data-tab-bar-look]")
      ?.getAttribute("data-tab-bar-look") ?? null
  );
}

beforeEach(() => {
  platform.native = false;
  platform.name = "web";
  __resetNativeTabBarForTests();
});

afterEach(() => {
  cleanup();
  __resetNativeTabBarForTests();
});

describe("the demo's tab bar follows the app's", () => {
  it("draws the web's bar on the web", () => {
    const { container } = render(<AppDemoBar />);
    expect(drawnLook(container)).toBe("web");
  });

  it("draws the iPhone's bar in the iPhone app, while it is set up and once shown", async () => {
    platform.native = true;
    platform.name = "ios";
    const { container, rerender } = render(<AppDemoBar />);
    expect(drawnLook(container)).toBe("iphone");

    await setUpNativeTabBar([{ id: "/", label: "Home", icon: "TabHome" }]);
    rerender(<AppDemoBar />);
    expect(drawnLook(container)).toBe("iphone");
  });

  it("draws the web's bar when the iPhone's could not be set up", async () => {
    platform.native = true;
    platform.name = "ios";
    await setUpNativeTabBar([{ id: "/", label: "Home", icon: undefined }]);
    const { container } = render(<AppDemoBar />);
    expect(drawnLook(container)).toBe("web");
  });

  it("draws Android's as the web's", () => {
    platform.native = true;
    platform.name = "android";
    const { container } = render(<AppDemoBar />);
    expect(drawnLook(container)).toBe("web");
  });
});

describe("the iPhone's bar as drawn", () => {
  it("has all five tabs, the open one alone filled and in the capsule", () => {
    const { container } = render(<DemoTabBar look="iphone" active="Food" />);
    const bar = container.querySelector<HTMLElement>(
      "[data-tab-bar-look='iphone']"
    )!;
    for (const label of ["Home", "Train", "Food", "Social", "Progress"]) {
      expect(within(bar).getByText(label)).toBeInTheDocument();
    }
    const filled = bar.querySelectorAll("[data-tab-icon='filled']");
    expect(filled).toHaveLength(1);
    const food = screen.getByText("Food").parentElement!;
    expect(food.contains(filled[0])).toBe(true);
    expect(
      bar.querySelectorAll("[aria-hidden='true'].rounded-full")
    ).toHaveLength(1);
    expect(
      food.querySelector("[aria-hidden='true'].rounded-full")
    ).not.toBeNull();
  });
});
