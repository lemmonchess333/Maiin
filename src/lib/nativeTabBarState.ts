/**
 * What the iPhone's own tab bar shows (`nativeTabBar.ts`), worked out from
 * the page: kept apart from the plugin and its setup so that only the
 * iPhone loads it, with `NativeTabBar`.
 */
import type { TabPath } from "./activeTab";
import type { NativeTabBarState } from "./nativeTabBar";

/** What the bar shows: the same conditions under which the web's bar is
 *  drawn and not covered. `covered` is a sheet, dialog or full-screen
 *  view over the bar's place on the page, which on the web would cover
 *  the web's bar; the iPhone's sits above the whole page, so it steps
 *  aside instead. */
export function nativeTabBarState(input: {
  hidden: boolean;
  covered: boolean;
  activeTab: TabPath | null;
  socialDot: string | null;
  dark: boolean;
  animated: boolean;
}): NativeTabBarState {
  return {
    visible: !input.hidden && !input.covered,
    selected: input.activeTab,
    dots: input.socialDot ? { "/social": input.socialDot } : {},
    dark: input.dark,
    animated: input.animated,
  };
}

/** Whether something on the page sits over the bar's place: the topmost
 *  element at points across it is not the place itself. The place is
 *  drawn where the web's bar is, at the same height in the stacking
 *  order, so what covers one would cover the other. */
export function placeCovered(
  place: Element,
  topmostAt: (x: number, y: number) => Element | null
): boolean {
  const rect = place.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const y = rect.top + Math.min(20, rect.height / 2);
  return [0.2, 0.5, 0.8].some((share) => {
    const top = topmostAt(rect.left + rect.width * share, y);
    return top !== null && top !== place && !place.contains(top);
  });
}
