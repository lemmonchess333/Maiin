import { useEffect, useRef, useState, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import type { PluginListenerHandle } from "@capacitor/core";
import type { TabIcon } from "@/components/icons/TabIcons";
import { SOCIAL_NEW_ACTIVITY } from "@/components/BottomNavigation";
import { activeTabForPath } from "@/lib/activeTab";
import { preloadTab } from "@/lib/preloadTab";
import { markTabSwitchStart } from "@/lib/perfTelemetry";
import { markTabBarTap } from "@/lib/tabBarTap";
import { retapTab } from "@/lib/tabRetap";
import { NATIVE_TAB_BAR_ATTRIBUTE, troposTabBar } from "@/lib/nativeTabBar";
import { nativeTabBarState, placeCovered } from "@/lib/nativeTabBarState";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";

interface NativeTabBarProps {
  tabs: readonly { to: string; icon: TabIcon; label: string }[];
  pathname: string;
  search?: string;
  from?: string | null;
  /** The notification tray holds something unread: Social's dot. */
  socialNewActivity: boolean;
  /** A screen with no tab bar: a pushed page, the keyboard up, a
   *  full-screen view. */
  hidden: boolean;
}

/**
 * The iPhone's own tab bar, set from the page (`src/lib/nativeTabBar.ts`).
 * It draws nothing itself but the bar's place: an empty block where the
 * web's bar would be, at the same height in the stacking order, which
 * keeps a guide card above the bar (`screenBand`) and tells when a sheet,
 * dialog or full-screen view comes over the bar's place. The bar steps
 * aside while one does, as the web's bar sat under it.
 */
export default function NativeTabBar({
  tabs,
  pathname,
  search = "",
  from = null,
  socialNewActivity,
  hidden,
}: NativeTabBarProps) {
  const navigate = useNavigate();
  const reducedMotion = useReducedMotion();
  const dark = useIsDarkTheme();
  const activeTab = activeTabForPath(pathname, { search, from });
  const placeRef = useRef<HTMLDivElement>(null);
  const covered = usePlaceCovered(placeRef, !hidden);
  const shownOnce = useRef(false);
  const socialLabel = tabs.find((tab) => tab.to === "/social")?.label;
  const socialDot =
    socialNewActivity && socialLabel
      ? `${socialLabel}, ${SOCIAL_NEW_ACTIVITY}`
      : null;

  // The page leaves the bar's room while this is on screen, and the bar
  // goes when it does (signed out, the run screen).
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute(NATIVE_TAB_BAR_ATTRIBUTE, "");
    return () => {
      root.removeAttribute(NATIVE_TAB_BAR_ATTRIBUTE);
      void troposTabBar()
        ?.setState({
          visible: false,
          selected: null,
          dots: {},
          dark: root.classList.contains("dark"),
          animated: false,
        })
        .catch(() => {});
    };
  }, []);

  useEffect(() => {
    const state = nativeTabBarState({
      hidden,
      covered,
      activeTab,
      socialDot,
      dark,
      // The first state lands at once; every change after it moves.
      animated: shownOnce.current,
    });
    shownOnce.current = true;
    void troposTabBar()
      ?.setState(state)
      .catch(() => {});
  }, [hidden, covered, activeTab, socialDot, dark]);

  // A tap does what a tap on the web's bar does: a new tab opens, and the
  // open one goes back to its top (and Social refreshes).
  const latest = useRef({
    pathname,
    search,
    activeTab,
    reducedMotion,
    navigate,
  });
  useEffect(() => {
    latest.current = { pathname, search, activeTab, reducedMotion, navigate };
  });
  useEffect(() => {
    const bar = troposTabBar();
    if (!bar) return;
    let handle: PluginListenerHandle | null = null;
    let gone = false;
    void bar
      .addListener("tabTap", ({ id }) => {
        if (typeof id !== "string") return;
        const now = latest.current;
        if (id !== now.activeTab) {
          markTabSwitchStart(now.activeTab, id);
          preloadTab(id);
        }
        if (now.pathname === id) retapTab(id, now.reducedMotion);
        else markTabBarTap(id);
        now.navigate(id, { replace: `${now.pathname}${now.search}` === id });
      })
      .then((added) => {
        if (gone) void added.remove();
        else handle = added;
      })
      .catch(() => {});
    return () => {
      gone = true;
      void handle?.remove();
    };
  }, []);

  if (hidden) return null;
  return (
    <div
      ref={placeRef}
      aria-hidden="true"
      data-tab-bar=""
      data-native-tab-bar-place=""
      className="fixed bottom-0 left-0 right-0 z-30"
      style={{ height: "calc(var(--tab-bar-size) + var(--safe-bottom))" }}
    />
  );
}

/** Whether something is over the bar's place, checked once a frame at
 *  most, whenever the page changes. */
function usePlaceCovered(
  place: RefObject<HTMLElement | null>,
  watching: boolean
): boolean {
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (!watching || typeof document.elementFromPoint !== "function") return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const el = place.current;
      setCovered(
        el ? placeCovered(el, (x, y) => document.elementFromPoint(x, y)) : false
      );
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "class",
        "data-state",
        "hidden",
        "open",
        "inert",
        "aria-hidden",
        "aria-modal",
      ],
    });
    window.addEventListener("resize", schedule);
    document.addEventListener("transitionend", schedule, true);
    document.addEventListener("animationend", schedule, true);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
      document.removeEventListener("transitionend", schedule, true);
      document.removeEventListener("animationend", schedule, true);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [watching, place]);
  return watching && covered;
}
