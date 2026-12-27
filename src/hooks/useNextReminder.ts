import { useEffect, useState } from "react";
import { nextReminderLine } from "@/lib/nextReminder";
import { subscribeNotificationScheduleChanges } from "@/lib/notificationScheduleEvents";
import {
  getPendingNotifications,
  type NotificationPermissionState,
} from "@/lib/notifications";

/** "Next: dinner at 18:30", from what this phone has scheduled, read again
 *  each time the schedule is set, and when `permission` changes. Null until
 *  it is known, and on the web, which holds none. */
export function useNextReminder(
  permission: NotificationPermissionState
): string | null {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let latest = 0;
    const read = () => {
      const mine = ++latest;
      void getPendingNotifications().then((pending) => {
        if (live && mine === latest) setLine(nextReminderLine(pending));
      });
    };
    read();
    const stop = subscribeNotificationScheduleChanges(read);
    return () => {
      live = false;
      stop();
    };
  }, [permission]);
  return line;
}
