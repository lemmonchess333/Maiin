/**
 * Settings → Health while Apple Health is still loading: no guess at a
 * state, no 0 and no "No steps yet" alert.
 */
import { groupText } from "@/test/localeGrouping";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

const steps = vi.hoisted(() => ({
  value: {
    status: "ambiguous",
    steps: null as number | null,
    connect: () => Promise.resolve(),
    pending: true,
  },
}));
vi.mock("@/hooks/useSteps", () => ({ useSteps: () => steps.value }));
const prefs = vi.hoisted(() => ({
  value: {
    prefs: { useWatchForRuns: false, saveWorkoutsToHealth: false },
    loading: false,
    failed: false,
    update: vi.fn().mockResolvedValue(true),
    retry: vi.fn(),
  },
}));
vi.mock("@/hooks/useConnectedTrainingPrefs", () => ({
  useConnectedTrainingPrefs: () => prefs.value,
}));
const release = vi.hoisted(() => ({ enabled: true }));
vi.mock("@/lib/connectedTrainingRelease", () => ({
  get CONNECTED_TRAINING_RELEASED() {
    return release.enabled;
  },
}));
const exportRelease = vi.hoisted(() => ({ enabled: true }));
vi.mock("@/lib/healthWorkoutExportRelease", () => ({
  get HEALTH_WORKOUT_EXPORT_RELEASED() {
    return exportRelease.enabled;
  },
}));
vi.mock("@/lib/auth", () => ({ useUid: () => "u1" }));
const pro = vi.hoisted(() => ({ isPro: true }));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: pro.isPro }),
}));
const body = vi.hoisted(() => ({
  asked: false,
  connect: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/hooks/useBodySignals", () => ({
  useBodySignalsAccess: (enabled: boolean) => ({
    asked: body.asked,
    canConnect: enabled && !body.asked,
    connect: body.connect,
  }),
}));
const navigate = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", () => ({ useNavigate: () => navigate }));
const health = vi.hoisted(() => ({
  available: true,
  authorization: "authorized",
  request: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/healthKit", () => ({
  openHealthSettings: vi.fn(),
  isWorkoutWriteAvailable: () => Promise.resolve(health.available),
  getWorkoutWriteAuthorization: () => Promise.resolve(health.authorization),
  requestWorkoutWritePermission: () => health.request(),
}));
const watch = vi.hoisted(() => ({
  status: {
    available: false,
    paired: false,
    installed: false,
    reachable: false,
    enabled: false,
  },
  setEnabled: vi.fn().mockResolvedValue(true),
}));
vi.mock("@/lib/watchRunBridge", () => ({
  getWatchRunStatus: () => Promise.resolve({ ...watch.status }),
  setWatchRunEnabled: (enabled: boolean) => watch.setEnabled(enabled),
  subscribeWatchRunConnection: () => Promise.resolve(() => {}),
}));
const platform = vi.hoisted(() => ({ native: false }));
vi.mock("@/lib/platform", () => ({
  isNativePlatform: () => platform.native,
}));
const exports = vi.hoisted(() => ({
  pending: [] as Array<{
    runId: string;
    status: "pending" | "pending-delete" | "blocked";
  }>,
  arrived: true,
  reconcile: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/healthWorkoutExport", () => ({
  pendingHealthWorkoutExports: () => exports.pending,
  healthWorkoutsExported: () => exports.arrived,
  reconcilePendingHealthExports: (uid: string) => exports.reconcile(uid),
}));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@/lib/settingsAnalytics", () => ({ track: analytics.track }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn() } }));
/* The runs switch has its own suite (HealthRunsSetting); here it is a
   marker, so this one stays about steps, the Watch and export. */
vi.mock("@/components/settings/HealthRunsSetting", () => ({
  default: () => <div data-testid="health-runs-setting" />,
}));
vi.mock("@/components/AccordionSection", () => ({
  default: ({
    children,
    subtitle,
  }: {
    children: React.ReactNode;
    subtitle: string;
  }) => (
    <div>
      <p>{subtitle}</p>
      {children}
    </div>
  ),
}));

import HealthSection from "../HealthSection";
import {
  isWatchRunLocallyDisabled,
  setWatchRunLocallyDisabled,
} from "@/lib/connectedTrainingPrefs";

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setWatchRunLocallyDisabled("u1", false);
  release.enabled = true;
  exportRelease.enabled = true;
  platform.native = false;
  exports.pending = [];
  exports.arrived = true;
  exports.reconcile.mockResolvedValue(undefined);
  pro.isPro = true;
  body.asked = false;
  steps.value = {
    status: "ambiguous",
    steps: null,
    connect: () => Promise.resolve(),
    pending: true,
  };
  prefs.value.prefs = {
    useWatchForRuns: false,
    saveWorkoutsToHealth: false,
  };
  prefs.value.loading = false;
  prefs.value.failed = false;
  watch.status = {
    available: false,
    paired: false,
    installed: false,
    reachable: false,
    enabled: false,
  };
  health.available = true;
  health.authorization = "authorized";
  health.request.mockResolvedValue(true);
  prefs.value.update.mockResolvedValue(true);
  watch.setEnabled.mockImplementation(async () => true);
});

describe("HealthSection", () => {
  it("shows a placeholder while loading, not a 0 or an alert", () => {
    render(<HealthSection />);
    expect(screen.queryByText("Steps")).toBeNull();
    expect(screen.queryByText("None yet today")).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
    expect(screen.queryByText("Not available here")).toBeNull();
  });

  it("shows the answer once loaded", () => {
    steps.value = {
      ...steps.value,
      pending: false,
      status: "connected",
      steps: 4200,
    };
    render(<HealthSection />);
    expect(screen.getByText("So far today")).toBeInTheDocument();
    expect(screen.getByText(groupText(4200))).toBeInTheDocument();
  });

  it.each([
    [
      "Not available here",
      {
        available: false,
        paired: false,
        installed: false,
        reachable: false,
        enabled: false,
      },
      false,
    ],
    [
      "No paired Apple Watch",
      {
        available: true,
        paired: false,
        installed: false,
        reachable: false,
        enabled: false,
      },
      false,
    ],
    [
      "Watch app not installed",
      {
        available: true,
        paired: true,
        installed: false,
        reachable: false,
        enabled: false,
      },
      true,
    ],
    [
      "Off",
      {
        available: true,
        paired: true,
        installed: true,
        reachable: true,
        enabled: false,
      },
      false,
    ],
    [
      "Connection lost",
      {
        available: true,
        paired: true,
        installed: true,
        reachable: false,
        enabled: true,
      },
      true,
    ],
    [
      "Ready for your next session",
      {
        available: true,
        paired: true,
        installed: true,
        reachable: true,
        enabled: true,
      },
      true,
    ],
    [
      "Active run",
      {
        available: true,
        paired: true,
        installed: true,
        reachable: true,
        enabled: true,
        activeSessionId: "run-1",
      },
      true,
    ],
    [
      "Active workout",
      {
        available: true,
        paired: true,
        installed: true,
        reachable: true,
        enabled: true,
        activeLiftSessionId: "lift-1",
      },
      true,
    ],
  ])("names the Watch's state: %s", async (label, status, useWatchForRuns) => {
    // The proposal's connection states, each from what native reports.
    prefs.value.prefs.useWatchForRuns = useWatchForRuns;
    watch.status = status;
    render(<HealthSection />);
    expect(screen.getByText("Connecting")).toBeInTheDocument();
    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(screen.queryByText("Connecting")).toBeNull();
  });

  it("shows unavailable Watch and export choices truthfully on web", async () => {
    // The web preview of a build with the gate on keeps both rows visible.
    health.available = false;
    render(<HealthSection />);
    await screen.findByText("It works in the Tropos iPhone app.");
    expect(
      screen.getByText("Steps, runs, Apple Watch, workout export")
    ).toBeInTheDocument();
    expect(screen.getByTestId("health-runs-setting")).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Use Apple Watch" })
    ).toBeDisabled();
    expect(
      screen.getByRole("switch", { name: "Save workouts to Apple Health" })
    ).toBeDisabled();
  });

  it("shows workout export while the Watch gate is off, with no Watch row", async () => {
    // A standard build embeds no Watch app, so it offers no switch for one
    // and no "not available in this version" to explain the switch. Export
    // is its own choice and stays.
    release.enabled = false;
    watch.status = {
      available: true,
      paired: true,
      installed: true,
      reachable: true,
      enabled: false,
    };
    steps.value = {
      ...steps.value,
      pending: false,
      status: "connected",
      steps: 4200,
    };
    render(<HealthSection />);
    expect(screen.getByText("So far today")).toBeInTheDocument();
    expect(screen.getByText("Steps, runs, workout export")).toBeInTheDocument();
    expect(screen.getByText("To Apple Health")).toBeInTheDocument();
    expect(screen.getByTestId("health-runs-setting")).toBeInTheDocument();
    expect(
      screen.getByRole("switch", { name: "Save workouts to Apple Health" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: "Use Apple Watch" })
    ).toBeNull();
    expect(screen.queryByText("Apple Watch")).toBeNull();
    expect(screen.queryByText(/in this version/)).toBeNull();
    expect(prefs.value.update).not.toHaveBeenCalled();
  });

  it("hides workout export when its own gate is off, even if the Watch is on", async () => {
    exportRelease.enabled = false;
    render(<HealthSection />);
    expect(screen.getByText("Steps, runs, Apple Watch")).toBeInTheDocument();
    expect(screen.queryByText("To Apple Health")).toBeNull();
    expect(
      screen.queryByRole("switch", { name: "Save workouts to Apple Health" })
    ).toBeNull();
    expect(
      await screen.findByRole("switch", { name: "Use Apple Watch" })
    ).toBeInTheDocument();
  });

  it("shows the failed-load notice when export choices cannot be read", () => {
    release.enabled = false;
    prefs.value.failed = true;
    render(<HealthSection />);
    expect(screen.getByText("From Apple Health")).toBeInTheDocument();
    expect(
      screen.getByText("Couldn’t load your Apple Health choices.")
    ).toBeInTheDocument();
  });

  it("hides the failed-load notice when neither Watch nor export is shown", () => {
    release.enabled = false;
    exportRelease.enabled = false;
    prefs.value.failed = true;
    render(<HealthSection />);
    expect(screen.getByText("From Apple Health")).toBeInTheDocument();
    expect(
      screen.queryByText("Couldn’t load your Apple Health choices.")
    ).toBeNull();
  });

  it("enables a paired Watch only after the account choice is saved", async () => {
    watch.status = {
      available: true,
      paired: true,
      installed: true,
      reachable: true,
      enabled: false,
    };
    render(<HealthSection />);
    const toggle = await screen.findByRole("switch", {
      name: "Use Apple Watch",
    });
    await waitFor(() => expect(toggle).toBeEnabled());
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(prefs.value.update).toHaveBeenCalledWith("useWatchForRuns", true)
    );
    expect(watch.setEnabled).toHaveBeenCalledWith(true);
    expect(prefs.value.update.mock.invocationCallOrder[0]).toBeLessThan(
      watch.setEnabled.mock.invocationCallOrder[0]
    );
    // Counted as a connection, for the release's measurement.
    await waitFor(() =>
      expect(analytics.track).toHaveBeenCalledWith("settings_toggle_changed", {
        toggle: "watch_runs",
        value: "on",
      })
    );
  });

  it("counts a Watch that could not be switched on as a failed attempt", async () => {
    watch.status = {
      available: true,
      paired: true,
      installed: true,
      reachable: true,
      enabled: false,
    };
    watch.setEnabled.mockImplementation(async () => false);
    render(<HealthSection />);
    const toggle = await screen.findByRole("switch", {
      name: "Use Apple Watch",
    });
    await waitFor(() => expect(toggle).toBeEnabled());
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(analytics.track).toHaveBeenCalledWith("settings_toggle_changed", {
        toggle: "watch_runs",
        value: "on:failed",
      })
    );
    expect(analytics.track).not.toHaveBeenCalledWith(
      "settings_toggle_changed",
      { toggle: "watch_runs", value: "on" }
    );
  });

  it("keeps Watch off after an opt-out server failure and a Settings remount", async () => {
    prefs.value.prefs.useWatchForRuns = true;
    prefs.value.update.mockImplementation(
      async (key: string, enabled: boolean) =>
        key !== "useWatchForRuns" || enabled
    );
    watch.status = {
      available: true,
      paired: true,
      installed: true,
      reachable: true,
      enabled: true,
    };
    watch.setEnabled.mockImplementation(async (enabled: boolean) => {
      watch.status.enabled = enabled;
      return true;
    });
    const view = render(<HealthSection />);
    const toggle = await screen.findByRole("switch", {
      name: "Use Apple Watch",
    });
    await waitFor(() => expect(toggle).toBeChecked());
    fireEvent.click(toggle);
    await waitFor(() => expect(watch.setEnabled).toHaveBeenCalledWith(false));
    fireEvent(document, new Event("visibilitychange"));
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(isWatchRunLocallyDisabled("u1")).toBe(true);
    expect(watch.setEnabled).not.toHaveBeenCalledWith(true);

    view.unmount();
    render(<HealthSection />);
    await waitFor(() =>
      expect(
        screen.getByRole("switch", { name: "Use Apple Watch" })
      ).not.toBeChecked()
    );
    expect(watch.setEnabled).not.toHaveBeenCalledWith(true);
  });

  it("retires the local Watch-off veto only after an explicit successful enable", async () => {
    setWatchRunLocallyDisabled("u1", true);
    prefs.value.prefs.useWatchForRuns = true;
    watch.status = {
      available: true,
      paired: true,
      installed: true,
      reachable: true,
      enabled: false,
    };
    watch.setEnabled.mockImplementation(async (enabled: boolean) => {
      if (enabled) expect(isWatchRunLocallyDisabled("u1")).toBe(true);
      watch.status.enabled = enabled;
      return true;
    });
    render(<HealthSection />);
    const toggle = await screen.findByRole("switch", {
      name: "Use Apple Watch",
    });
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => expect(watch.setEnabled).toHaveBeenCalledWith(true));
    await waitFor(() => expect(isWatchRunLocallyDisabled("u1")).toBe(false));
  });

  it("does not save workout export consent when Health write access is refused", async () => {
    health.request.mockResolvedValue(false);
    render(<HealthSection />);
    const toggle = await screen.findByRole("switch", {
      name: "Save workouts to Apple Health",
    });
    await waitFor(() => expect(toggle).toBeEnabled());
    fireEvent.click(toggle);
    await waitFor(() => expect(health.request).toHaveBeenCalled());
    expect(prefs.value.update).not.toHaveBeenCalledWith(
      "saveWorkoutsToHealth",
      true
    );
  });

  describe("what is waiting to reach Apple Health", () => {
    const add = (runId: string) => ({ runId, status: "pending" as const });
    const remove = (runId: string) => ({
      runId,
      status: "pending-delete" as const,
    });
    beforeEach(() => {
      platform.native = true;
      prefs.value.prefs.saveWorkoutsToHealth = true;
    });

    it("counts runs only when every one is a run to add", async () => {
      health.authorization = "denied";
      exports.pending = [add("r1"), add("r2")];
      render(<HealthSection />);
      expect(await screen.findByText("2 runs waiting")).toBeInTheDocument();
      expect(screen.getByText("Both are saved in Tropos.")).toBeInTheDocument();
      cleanup();
      exports.pending = [add("r1"), remove("r2")];
      render(<HealthSection />);
      expect(await screen.findByText("2 changes pending")).toBeInTheDocument();
      expect(
        screen.getByText("1 run to add, 1 to remove.")
      ).toBeInTheDocument();
    });

    it("gives the way through iPhone Settings only when access is the reason", async () => {
      health.authorization = "denied";
      exports.pending = [add("r1")];
      render(<HealthSection />);
      // Health is not in the same place on every iPhone, so it is searched for.
      expect(
        await screen.findByText(
          /isn’t allowed to add them yet.*search for Health/
        )
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Open iPhone Settings" })
      ).toBeInTheDocument();
      cleanup();
      health.authorization = "authorized";
      render(<HealthSection />);
      expect(await screen.findByText("1 run waiting")).toBeInTheDocument();
      expect(screen.getByText(/needs a connection/)).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Open iPhone Settings" })
      ).toBeNull();
    });

    it("sends them by itself on the way back from Settings, and says they are there", async () => {
      health.authorization = "denied";
      exports.pending = [add("r1"), add("r2")];
      render(<HealthSection />);
      await screen.findByText("2 runs waiting");
      document.dispatchEvent(new Event("visibilitychange"));
      await waitFor(() =>
        expect(screen.getByText("2 runs waiting")).toBeInTheDocument()
      );
      expect(exports.reconcile).not.toHaveBeenCalled();
      health.authorization = "authorized";
      exports.reconcile.mockImplementation(async () => {
        exports.pending = [];
      });
      document.dispatchEvent(new Event("visibilitychange"));
      expect(await screen.findByText("Both added")).toBeInTheDocument();
      expect(exports.reconcile).toHaveBeenCalledExactlyOnceWith("u1");
    });

    it("never says a run was added when it stopped waiting some other way", async () => {
      exports.pending = [add("r1")];
      exports.arrived = false;
      exports.reconcile.mockImplementation(async () => {
        exports.pending = [];
      });
      render(<HealthSection />);
      await screen.findByText("1 run waiting");
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(
        await screen.findByText("Apple Health is up to date")
      ).toBeInTheDocument();
      expect(screen.queryByText("Run added")).toBeNull();
    });

    it("keeps a cleanup in sight, and sends it, in a build without connected training", async () => {
      release.enabled = false;
      health.authorization = "unavailable";
      exports.pending = [remove("r1")];
      render(<HealthSection />);
      expect(await screen.findByText("1 change pending")).toBeInTheDocument();
      expect(
        screen.getByText("1 run to remove from Apple Health.")
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("switch", { name: "Use Apple Watch" })
      ).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(exports.reconcile).toHaveBeenCalledWith("u1"));
    });

    it("says runs cannot be added while access is off, with none waiting yet", async () => {
      health.authorization = "denied";
      render(<HealthSection />);
      expect(
        await screen.findByText("Runs can’t be added yet")
      ).toBeInTheDocument();
      expect(
        screen.getByText("They stay saved in Tropos.")
      ).toBeInTheDocument();
      expect(screen.getByText("Waiting for permission")).toBeInTheDocument();
      expect(
        screen.getByRole("switch", { name: "Save workouts to Apple Health" })
      ).toBeChecked();
    });
  });

  it("a day of no steps is where to look, never a refusal iOS does not report", () => {
    steps.value = { ...steps.value, pending: false, status: "ambiguous" };
    render(<HealthSection />);
    expect(screen.getByText("None yet today")).toBeInTheDocument();
    expect(screen.getByText("Expecting steps here?")).toBeInTheDocument();
    expect(screen.getByText(/search for Health/)).toBeInTheDocument();
    expect(screen.queryByText(/isn’t allowed|denied/)).toBeNull();
  });

  describe("sleep and heart", () => {
    beforeEach(() => {
      platform.native = true;
      release.enabled = false;
      steps.value = {
        ...steps.value,
        pending: false,
        status: "connected",
        steps: 4200,
      };
    });

    it("connects from here for Pro, and says it stays on the phone once it has", () => {
      render(<HealthSection />);
      fireEvent.click(
        screen.getByRole("button", { name: "Connect sleep and heart" })
      );
      expect(body.connect).toHaveBeenCalledOnce();
      cleanup();
      body.asked = true;
      render(<HealthSection />);
      expect(
        screen.getByText("For your readiness. Stays on this phone")
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Connect/ })).toBeNull();
    });

    it("opens Pro for an account without it", () => {
      pro.isPro = false;
      render(<HealthSection />);
      fireEvent.click(screen.getByRole("button", { name: /^Sleep and heart/ }));
      expect(navigate).toHaveBeenCalledWith("/upgrade?from=settings");
      expect(body.connect).not.toHaveBeenCalled();
    });
  });

  it("reconciles pending Health exports immediately after Allow access grants permission", async () => {
    platform.native = true;
    prefs.value.prefs.saveWorkoutsToHealth = true;
    health.authorization = "notDetermined";
    health.request.mockImplementation(async () => {
      health.authorization = "authorized";
      return true;
    });
    render(<HealthSection />);
    const allowBtn = await screen.findByRole("button", {
      name: "Allow access",
    });
    fireEvent.click(allowBtn);
    await waitFor(() => expect(health.request).toHaveBeenCalled());
    await waitFor(() => expect(exports.reconcile).toHaveBeenCalledWith("u1"));
  });
});
