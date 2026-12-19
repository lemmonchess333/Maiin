import { useEffect, useSyncExternalStore } from "react";
import type { TabIcon } from "@/components/icons/TabIcons";
import { tabIconImage } from "@/components/icons/tabIconImages";
import {
  nativeTabBarStatus,
  setUpNativeTabBar,
  watchNativeTabBarStatus,
  type NativeTabBarStatus,
} from "@/lib/nativeTabBar";

/** Which tab bar the app draws: the iPhone's own once it is set up, the
 *  web's on the web, on Android and whenever the iPhone's cannot be set
 *  up, and neither for the moment it takes to find out. */
export function useNativeTabBar(
  tabs: readonly { to: string; icon: TabIcon; label: string }[]
): NativeTabBarStatus {
  const status = useSyncExternalStore(
    watchNativeTabBarStatus,
    nativeTabBarStatus,
    () => "web" as const
  );
  useEffect(() => {
    if (status !== "pending") return;
    void setUpNativeTabBar(
      tabs.map((tab) => ({
        id: tab.to,
        label: tab.label,
        icon: tabIconImage(tab.icon),
      }))
    );
  }, [status, tabs]);
  return status;
}
