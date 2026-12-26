import { useCallback, useEffect, useRef, useState } from "react";
import {
  getNotificationPermissionState,
  type NotificationPermissionState,
} from "@/lib/notifications";

/**
 * Whether this phone lets Tropos notify, read as the page opens and again
 * each time the app comes back to the front: the answer is changed in
 * iPhone Settings, not here, so coming back is when it can have moved.
 * "default" until the first read answers.
 */
export function useNotificationPermission(): {
  permission: NotificationPermissionState;
  refresh: () => void;
} {
  const [permission, setPermission] =
    useState<NotificationPermissionState>("default");
  const active = useRef(false);
  const latest = useRef(0);
  const refresh = useCallback(() => {
    const mine = ++latest.current;
    void getNotificationPermissionState().then((next) => {
      if (active.current && mine === latest.current) setPermission(next);
    });
  }, []);
  useEffect(() => {
    active.current = true;
    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visible);
    return () => {
      active.current = false;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);
  return { permission, refresh };
}
