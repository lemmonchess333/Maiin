/**
 * A reminder that is turned off, or whose person signs out, while it is
 * being scheduled. Scheduling waits twice, for the permission read and for
 * iOS to take the notification, and a cancel in between found nothing to
 * cancel: the reminder was armed afterwards, for someone who had turned it
 * off or for the next person on the phone.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { auth, armed, plugin, waits } = vi.hoisted(() => {
  const armed = new Map<number, { title: string }>();
  const waits = {
    permission: null as Promise<void> | null,
    schedule: null as Promise<void> | null,
    pending: null as Promise<void> | null,
  };
  type Sent = { notifications: { id: number; title: string }[] };
  return {
    auth: { currentUser: { uid: "ana" } as { uid: string } | null },
    armed,
    waits,
    plugin: {
      checkPermissions: vi.fn(async () => {
        await waits.permission;
        return { display: "granted" };
      }),
      schedule: vi.fn(async ({ notifications }: Sent) => {
        await waits.schedule;
        for (const { id, title } of notifications) armed.set(id, { title });
        return { notifications: [] };
      }),
      cancel: vi.fn(
        async ({ notifications }: { notifications: { id: number }[] }) => {
          for (const { id } of notifications) armed.delete(id);
        }
      ),
      getPending: vi.fn(async () => {
        const notifications = [...armed.keys()].map((id) => ({ id }));
        await waits.pending;
        return { notifications };
      }),
      removeAllDeliveredNotifications: vi.fn(async () => {}),
    },
  };
});
vi.mock("@/lib/firebase", () => ({ auth, db: {} }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true },
}));
vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: plugin,
}));

import {
  cancelAllNotifications,
  cancelNotification,
  scheduleNotification,
} from "../notifications";

const LUNCH = { id: 1002, title: "Time for lunch", body: "" };
const titles = () => [...armed.values()].map((one) => one.title);

/** A wait the test ends itself. */
function held(which: keyof typeof waits): () => void {
  let end!: () => void;
  waits[which] = new Promise<void>((resolve) => {
    end = resolve;
  });
  return end;
}

beforeEach(() => {
  armed.clear();
  waits.permission = waits.schedule = waits.pending = null;
  auth.currentUser = { uid: "ana" };
  vi.clearAllMocks();
});

describe.each(["permission", "schedule"] as const)(
  "while the %s call is waiting",
  (where) => {
    const begin = async (owner?: string) => {
      const end = held(where);
      const scheduling = scheduleNotification({ ...LUNCH, uid: owner });
      const call =
        where === "permission" ? plugin.checkPermissions : plugin.schedule;
      await vi.waitFor(() => expect(call).toHaveBeenCalled());
      return { end, scheduling };
    };

    it("a cancel of that reminder stands", async () => {
      const { end, scheduling } = await begin();
      await cancelNotification(LUNCH.id);
      end();
      expect(await scheduling).toBe(false);
      expect(titles()).toEqual([]);
    });

    it("a cancel of another reminder leaves it", async () => {
      const { end, scheduling } = await begin();
      await cancelNotification(1003);
      end();
      expect(await scheduling).toBe(true);
      expect(titles()).toEqual(["Time for lunch"]);
    });

    it("signing out stands", async () => {
      const { end, scheduling } = await begin("ana");
      await cancelAllNotifications();
      auth.currentUser = null;
      end();
      expect(await scheduling).toBe(false);
      expect(titles()).toEqual([]);
    });

    it("another account signing in stands", async () => {
      const { end, scheduling } = await begin("ana");
      auth.currentUser = { uid: "ben" };
      end();
      expect(await scheduling).toBe(false);
      expect(titles()).toEqual([]);
    });

    it("scheduled again after the cancel, the new one is kept", async () => {
      const { end, scheduling } = await begin();
      await cancelNotification(LUNCH.id);
      waits[where] = null;
      const again = scheduleNotification({ ...LUNCH, title: "Lunch at one" });
      expect(await again).toBe(true);
      end();
      expect(await scheduling).toBe(false);
      // iOS keeps one notification per id: the older call must not take it
      // off again, whichever of the two landed last.
      expect(armed.has(LUNCH.id)).toBe(true);
    });
  }
);

describe("another account", () => {
  it("a reminder for an account that has left is not scheduled at all", async () => {
    auth.currentUser = { uid: "ben" };
    expect(await scheduleNotification({ ...LUNCH, uid: "ana" })).toBe(false);
    expect(plugin.schedule).not.toHaveBeenCalled();
  });

  it("clearing what the last account left keeps what the new one has set", async () => {
    // Set on this phone before the app was last closed.
    armed.set(3001, { title: "Ana’s streak" });
    await scheduleNotification({ ...LUNCH, uid: "ana" });
    auth.currentUser = { uid: "ben" };
    await scheduleNotification({ id: 1001, title: "Ben’s", body: "" });
    await cancelAllNotifications({ keep: "ben" });
    expect(titles()).toEqual(["Ben’s"]);
  });

  it("keeps one the new account sets while the last one's are being read", async () => {
    await scheduleNotification({ ...LUNCH, uid: "ana" });
    auth.currentUser = { uid: "ben" };
    const end = held("pending");
    const clearing = cancelAllNotifications({ keep: "ben" });
    await scheduleNotification({ ...LUNCH, title: "Ben’s", uid: "ben" });
    end();
    await clearing;
    expect(titles()).toEqual(["Ben’s"]);
  });

  it("takes what was already delivered off the lock screen at sign-out", async () => {
    await cancelAllNotifications();
    expect(plugin.removeAllDeliveredNotifications).toHaveBeenCalledTimes(1);
  });
});
