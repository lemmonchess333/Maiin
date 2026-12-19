/**
 * Settings, Apple Health: the switch for runs added from Apple Health
 * (Run31). Turning it on is the yes; off stops adding and keeps the runs.
 * The flow's rules have their own suite; here the steps are spies.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { HealthRunsState } from "@/lib/healthRunFlow";

const flow = vi.hoisted(() => ({
  state: null as unknown as HealthRunsState,
  look: vi.fn(),
  turnOff: vi.fn(),
  refresh: vi.fn(),
  replay: vi.fn(),
}));
vi.mock("@/hooks/useHealthRuns", () => ({
  useHealthRuns: () => flow.state,
  loadHealthRunSteps: async () => ({ lookForHealthRuns: flow.look }),
}));
vi.mock("@/lib/healthRunFlow", () => ({
  turnOffHealthRuns: flow.turnOff,
  refreshHealthRuns: flow.refresh,
  replaySample: flow.replay,
}));
vi.mock("@/lib/auth", () => ({
  useUid: () => "ana",
  useAuth: () => ({ profile: { weightKg: 70 } }),
}));
const platform = vi.hoisted(() => ({ native: true }));
vi.mock("@/lib/platform", () => ({ isNativePlatform: () => platform.native }));
const analytics = vi.hoisted(() => ({ track: vi.fn() }));
vi.mock("@/lib/settingsAnalytics", () => ({ track: analytics.track }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() })
);
vi.mock("@/lib/toast", () => ({ toast }));

import HealthRunsSetting from "../HealthRunsSetting";

const LABEL = "Add runs from Apple Health";

function stand(next: Partial<HealthRunsState>) {
  flow.state = {
    uid: "ana",
    phase: "offer",
    sample: false,
    found: [],
    added: [],
    ...next,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  platform.native = true;
  stand({});
});
afterEach(cleanup);

describe("on the iPhone", () => {
  it("reads the account again when it opens", () => {
    render(<HealthRunsSetting />);
    expect(flow.refresh).toHaveBeenCalledWith("ana");
  });

  it.each(["offer", "waiting", "found", "off"] as const)(
    "is off while %s",
    (phase) => {
      stand({ phase });
      render(<HealthRunsSetting />);
      expect(screen.getByRole("switch", { name: LABEL })).not.toBeChecked();
    }
  );

  it("on is the yes: it adds the month's runs and says how many", async () => {
    flow.look.mockResolvedValue({ outcome: "added", count: 4 });
    render(<HealthRunsSetting />);
    fireEvent.click(screen.getByRole("switch", { name: LABEL }));
    await waitFor(() =>
      expect(flow.look).toHaveBeenCalledWith("ana", {
        weightKg: 70,
        viaSwitch: true,
      })
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("4 runs added")
    );
    expect(analytics.track).toHaveBeenCalledWith("settings_toggle_changed", {
      toggle: "health_runs",
      value: "on",
    });
  });

  it("says so when Health could not be read", async () => {
    flow.look.mockResolvedValue({ outcome: "unreadable" });
    render(<HealthRunsSetting />);
    fireEvent.click(screen.getByRole("switch", { name: LABEL }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn’t read Apple Health. Try again."
      )
    );
    expect(analytics.track).toHaveBeenCalledWith("settings_toggle_changed", {
      toggle: "health_runs",
      value: "on:failed",
    });
  });

  it("off stops adding, with nothing read", () => {
    stand({ phase: "watching" });
    render(<HealthRunsSetting />);
    const toggle = screen.getByRole("switch", { name: LABEL });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(flow.turnOff).toHaveBeenCalledWith("ana");
    expect(flow.look).not.toHaveBeenCalled();
  });

  it("waits while a step is under way", () => {
    stand({ phase: "looking" });
    render(<HealthRunsSetting />);
    expect(screen.getByRole("switch", { name: LABEL })).toBeDisabled();
  });

  it("says where Health is not available", () => {
    stand({ phase: "unavailable" });
    render(<HealthRunsSetting />);
    expect(screen.getByRole("switch", { name: LABEL })).toBeDisabled();
    expect(screen.getByText("Not available here")).toBeInTheDocument();
  });
});

describe("on the web", () => {
  beforeEach(() => {
    platform.native = false;
  });

  it("says where it works, reads nothing, and offers the sample again", () => {
    stand({ phase: "unavailable", sample: true });
    render(<HealthRunsSetting />);
    expect(flow.refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("switch", { name: LABEL })).toBeDisabled();
    expect(
      screen.getByText("Apple Health is read in the Tropos iPhone app.")
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See a sample" }));
    expect(flow.replay).toHaveBeenCalledWith("ana");
  });

  it("offers no sample under automation", () => {
    stand({ phase: "unavailable", sample: false });
    render(<HealthRunsSetting />);
    expect(screen.queryByRole("button", { name: "See a sample" })).toBeNull();
  });
});
