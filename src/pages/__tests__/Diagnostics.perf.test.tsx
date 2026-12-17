import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Diagnostics from "../Diagnostics";
import {
  recordAuthResolved,
  recordCallableLatency,
  recordFirestoreRead,
  recordFrameSample,
  recordHomeReady,
  recordListenerAttach,
  recordProfileReady,
  resetPerfTelemetryForTests,
} from "@/lib/perfTelemetry";

vi.stubGlobal("__APP_VERSION__", "1.2.0");

vi.mock("@/lib/auth", () => ({
  useUid: () => null,
}));
vi.mock("@/lib/appCheck", () => ({
  isAppCheckActive: () => false,
  getAppCheckToken: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/analyticsProvider", () => ({
  getAnalyticsStatus: () => "off",
  analyticsSettled: () => Promise.resolve(false),
  logAnalyticsEvent: vi.fn(),
}));
vi.mock("@/lib/notifications", () => ({
  getNotificationPermissionState: vi.fn().mockResolvedValue("default"),
  getPendingNotifications: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/offlineQueue", () => ({
  getQueueLength: () => 0,
}));
vi.mock("@/lib/crashReporting", () => ({
  crashReportingStatus: () => "web",
  sendTestCrash: vi.fn(),
}));
vi.mock("@/lib/firebase", () => ({
  db: {},
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

describe("Diagnostics — Speed (this session)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPerfTelemetryForTests({ coldStartEligible: true });
  });

  it("renders live speed metrics and copies the speed report", async () => {
    const nowSpy = vi.spyOn(performance, "now");
    nowSpy.mockReturnValueOnce(110);
    recordAuthResolved(true);
    nowSpy.mockReturnValueOnce(220);
    recordProfileReady("cache");
    nowSpy.mockReturnValueOnce(580);
    recordHomeReady();
    recordFrameSample(72, "/food");
    recordListenerAttach();
    recordFirestoreRead({ source: "server", docs: 9, isQueryOp: true });
    recordCallableLatency({
      endpoint: "analyzeFoodText",
      callMs: 910,
      ok: true,
    });

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(
      <MemoryRouter>
        <Diagnostics />
      </MemoryRouter>
    );

    expect(screen.getByText("Speed (this session)")).toBeInTheDocument();
    expect(screen.getByText("580 ms")).toBeInTheDocument();
    expect(
      screen.getByText(/auth 110 ms · profile 220 ms \(cache\)/)
    ).toBeInTheDocument();
    expect(
      screen.getByText("1/1 >50 ms (100.0%) · 0 >100 ms")
    ).toBeInTheDocument();
    expect(
      screen.getByText("9 server · 0 cache · 1 reads")
    ).toBeInTheDocument();
    expect(
      screen.getByText("1 active · peak 1 · 1 mounts")
    ).toBeInTheDocument();
    expect(screen.getByText("analyzeFoodText")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Copy speed report" }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const copied = writeText.mock.calls[0][0] as string;
    expect(copied).toContain("Tropos Speed Report (v1.2.0, web)");
    expect(copied).toContain("home=580 ms");
    expect(copied).toContain("analyzeFoodText: 1x");
  });
});
