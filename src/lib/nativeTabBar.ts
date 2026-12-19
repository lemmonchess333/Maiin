/**
 * The iPhone's own tab bar: `ios/App/App/TroposTabBarPlugin.swift`, drawn
 * by UIKit over the page in place of the web's `BottomNavigation`, so the
 * five tabs are the system's (its glass, its selection, the long-press
 * label at large text sizes, VoiceOver's "Tab, 1 of 5").
 *
 * The web keeps every decision; the bar only draws them. `NativeTabBar`
 * sends the state on every change (`nativeTabBarState.ts`) and answers
 * its taps. The bar's height above the home indicator comes back and is
 * put on the page as `--native-tab-bar-size`, which `src/index.css` makes
 * the tab bar's size while `data-native-tab-bar` is on <html>, so pages
 * leave the room for it they left for the web's bar.
 *
 * A build without the plugin, a tab with no icon in the app, or any other
 * failure to set the bar up leaves the web's bar, as before. The web and
 * Android keep the web's bar.
 */
import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import { isNativePlatform } from "./platform";

export interface NativeTab {
  /** The tab's address, which a tap sends back. */
  id: string;
  label: string;
  /** The asset catalog's image, `TabHome`; `TabHomeFilled` is the open one. */
  icon: string;
}

export interface NativeTabBarState {
  visible: boolean;
  /** The open tab, or null on a page that belongs to none. */
  selected: string | null;
  /** The tabs that carry a dot, each with what VoiceOver says for it. */
  dots: Record<string, string>;
  dark: boolean;
  animated: boolean;
}

export interface TroposTabBarPlugin {
  configure(options: { tabs: NativeTab[] }): Promise<{ size?: number }>;
  setState(options: NativeTabBarState): Promise<void>;
  addListener(
    event: "tabTap",
    listener: (event: { id?: unknown }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    event: "sizeChange",
    listener: (event: { size?: unknown }) => void
  ): Promise<PluginListenerHandle>;
}

/** On <html> while the iPhone's bar is the one on screen. */
export const NATIVE_TAB_BAR_ATTRIBUTE = "data-native-tab-bar";
export const NATIVE_TAB_BAR_SIZE = "--native-tab-bar-size";

/** "web": the web's bar. "pending": the iPhone's is being set up, and
 *  neither shows. "native": the iPhone's. */
export type NativeTabBarStatus = "web" | "pending" | "native";

let plugin: TroposTabBarPlugin | null = null;
let status: NativeTabBarStatus | null = null;
const watchers = new Set<() => void>();

/** The plugin, in the iPhone app only. */
export function troposTabBar(): TroposTabBarPlugin | null {
  if (!isNativePlatform() || Capacitor.getPlatform() !== "ios") return null;
  plugin ??= registerPlugin<TroposTabBarPlugin>("TroposTabBar");
  return plugin;
}

export function nativeTabBarStatus(): NativeTabBarStatus {
  return status ?? (troposTabBar() ? "pending" : "web");
}

export function watchNativeTabBarStatus(onChange: () => void): () => void {
  watchers.add(onChange);
  return () => watchers.delete(onChange);
}

function settle(next: NativeTabBarStatus): NativeTabBarStatus {
  status = next;
  for (const watcher of watchers) watcher();
  return next;
}

function applySize(size: unknown): void {
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) return;
  document.documentElement.style.setProperty(NATIVE_TAB_BAR_SIZE, `${size}px`);
}

let setUp: Promise<NativeTabBarStatus> | null = null;

/** Set the iPhone's bar up once for the life of the page. Every tab must
 *  have an icon in the app; any failure leaves the web's bar. */
export function setUpNativeTabBar(
  tabs: ReadonlyArray<{ id: string; label: string; icon: string | undefined }>
): Promise<NativeTabBarStatus> {
  if (setUp) return setUp;
  const bar = troposTabBar();
  const complete = tabs.every((tab): tab is NativeTab => Boolean(tab.icon));
  if (!bar || !complete || tabs.length === 0) {
    setUp = Promise.resolve(settle("web"));
    return setUp;
  }
  setUp = (async () => {
    try {
      const { size } = await bar.configure({ tabs: tabs as NativeTab[] });
      applySize(size);
      await bar.addListener("sizeChange", (event) => applySize(event.size));
      return settle("native");
    } catch {
      return settle("web");
    }
  })();
  return setUp;
}

export function __resetNativeTabBarForTests(): void {
  plugin = null;
  status = null;
  setUp = null;
  watchers.clear();
}
