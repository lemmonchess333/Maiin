/**
 * ActivityNotificationsGroup — a switch per kind of activity notification
 * (S3). The server reads the same map and writes nothing for a kind that
 * is off; that half is pinned in functions/__tests__/socialFanout.test.js
 * and the agreement between the two in notificationPreferences.cross.test.ts.
 *
 * Here: each switch shows what the server will do (a stored choice, else
 * the default), and a flip saves the whole map, shows at once, and goes
 * back if the save fails. The harness stands in for AuthProvider:
 * `updateProfile` changes the profile when the save succeeds and leaves it
 * when it fails, as the real one does.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  act,
} from "@testing-library/react";
import type { NotificationPreferences } from "@/lib/notificationPreferences";

const auth = vi.hoisted(() => ({
  profile: null as null | {
    uid: string;
    notificationPreferences?: NotificationPreferences | null;
  },
  updateProfile: vi.fn(),
}));

const phone = vi.hoisted(() => ({ permission: "granted" }));
vi.mock("@/hooks/useNotificationPermission", () => ({
  useNotificationPermission: () => ({
    permission: phone.permission,
    refresh: vi.fn(),
  }),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => auth }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import ActivityNotificationsGroup from "../ActivityNotificationsGroup";

function switchFor(label: string) {
  return screen.getByRole("switch", { name: label });
}

function shown() {
  return Object.fromEntries(
    [
      "Props",
      "Comments",
      "New followers",
      "Follow requests",
      "Circles",
      "Spaces",
      "Invites",
      "Leagues",
    ].map((l) => [l, switchFor(l).getAttribute("aria-checked") === "true"])
  );
}

beforeEach(() => {
  phone.permission = "granted";
  auth.profile = { uid: "u1" };
  auth.updateProfile = vi.fn(
    async (patch: { notificationPreferences: NotificationPreferences }) => {
      auth.profile = { ...auth.profile!, ...patch };
      return { ok: true };
    }
  );
});

afterEach(() => cleanup());

describe("ActivityNotificationsGroup", () => {
  it("shows S3's defaults to someone who never chose, and Polish2's follow requests and Soc15's invites and leagues on", () => {
    render(<ActivityNotificationsGroup />);
    expect(shown()).toEqual({
      Props: true,
      Comments: true,
      "New followers": false,
      "Follow requests": true,
      Circles: true,
      Spaces: true,
      Invites: true,
      Leagues: true,
    });
  });

  it("shows a stored choice over the default", () => {
    auth.profile = {
      uid: "u1",
      notificationPreferences: { kudos: false, follows: true },
    };
    render(<ActivityNotificationsGroup />);
    expect(shown()).toMatchObject({
      Props: false,
      "New followers": true,
      Comments: true,
    });
  });

  it("saves the whole map, defaults filled in, when a switch flips", async () => {
    render(<ActivityNotificationsGroup />);
    await act(async () => {
      fireEvent.click(switchFor("New followers"));
    });
    expect(auth.updateProfile).toHaveBeenCalledTimes(1);
    expect(auth.updateProfile).toHaveBeenCalledWith({
      notificationPreferences: {
        kudos: true,
        comments: true,
        follows: true,
        followRequests: true,
        circles: true,
        spaces: true,
        invites: true,
        leagues: true,
      },
    });
    expect(switchFor("New followers")).toHaveAttribute("aria-checked", "true");
  });

  it("shows the change while the save is in flight, and keeps it once saved", async () => {
    let finish!: () => void;
    auth.updateProfile = vi.fn(
      (patch: { notificationPreferences: NotificationPreferences }) =>
        new Promise((resolve) => {
          finish = () => {
            auth.profile = { ...auth.profile!, ...patch };
            resolve({ ok: true });
          };
        })
    );
    render(<ActivityNotificationsGroup />);
    fireEvent.click(switchFor("Props"));
    expect(switchFor("Props")).toHaveAttribute("aria-checked", "false");
    await act(async () => finish());
    expect(switchFor("Props")).toHaveAttribute("aria-checked", "false");
  });

  it("goes back when the save fails", async () => {
    auth.updateProfile = vi.fn(async () => ({
      ok: false,
      error: new Error("permission-denied"),
    }));
    render(<ActivityNotificationsGroup />);
    await act(async () => {
      fireEvent.click(switchFor("Circles"));
    });
    expect(auth.updateProfile).toHaveBeenCalledTimes(1);
    expect(switchFor("Circles")).toHaveAttribute("aria-checked", "true");
  });

  it("keeps an earlier flip when two saves overlap", async () => {
    const pending: Array<() => void> = [];
    auth.updateProfile = vi.fn(
      (patch: { notificationPreferences: NotificationPreferences }) =>
        new Promise((resolve) => {
          pending.push(() => {
            auth.profile = { ...auth.profile!, ...patch };
            resolve({ ok: true });
          });
        })
    );
    render(<ActivityNotificationsGroup />);
    fireEvent.click(switchFor("Props"));
    fireEvent.click(switchFor("Spaces"));
    // The second save carries the first flip too.
    expect(auth.updateProfile).toHaveBeenLastCalledWith({
      notificationPreferences: expect.objectContaining({
        kudos: false,
        spaces: false,
      }),
    });
    // The first save settling must not show the second flip undone.
    await act(async () => pending[0]());
    expect(switchFor("Spaces")).toHaveAttribute("aria-checked", "false");
    await act(async () => pending[1]());
    expect(shown()).toMatchObject({ Props: false, Spaces: false });
  });

  it("says where these appear, and which also come to the phone (App1 Q18, Run27 call 10)", () => {
    render(<ActivityNotificationsGroup />);
    expect(
      screen.getByText(
        "These show under the bell on Social. With notifications on, comments, follow requests, invites, league results and meet-up reminders also come to your phone."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "On your shared sessions. To your phone once a day, at 19:00"
      )
    ).toBeInTheDocument();
    expect(screen.queryByText("Under the bell only")).toBeNull();
    // The Circles switch names the meet-up notices it carries.
    expect(
      screen.getByText("Meet-ups, cheers, milestones and new members")
    ).toBeInTheDocument();
  });

  /* The switches still work there: what they turn off is the notification
     itself, under the bell too. */
  it("says they are under the bell only while the phone lets nothing through", () => {
    phone.permission = "denied";
    render(<ActivityNotificationsGroup />);
    expect(screen.getByText("Under the bell only")).toBeInTheDocument();
    expect(
      screen.getByText("These still show under the bell on Social.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/also come to your phone/)).toBeNull();
    expect(screen.getByText("On your shared sessions")).toBeInTheDocument();
    expect(screen.queryByText(/19:00/)).toBeNull();
    for (const toggle of screen.getAllByRole("switch"))
      expect(toggle).toBeEnabled();
  });
});
