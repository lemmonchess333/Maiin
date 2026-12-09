import { beforeEach, describe, expect, it, vi } from "vitest";

const isNativePlatformMock = vi.fn();
vi.mock("../platform", () => ({
  isNativePlatform: () => isNativePlatformMock(),
}));

const tropos = {
  startHold: vi.fn(async (_options: unknown) => {}),
  stopHold: vi.fn(async () => {}),
};
vi.mock("@capacitor/core", () => ({ registerPlugin: () => tropos }));

beforeEach(() => {
  vi.resetModules();
  isNativePlatformMock.mockReset();
  tropos.startHold.mockReset().mockImplementation(async () => {});
  tropos.stopHold.mockReset().mockImplementation(async () => {});
});

describe("startHapticHold", () => {
  it("does not swell on the web", async () => {
    isNativePlatformMock.mockReturnValue(false);
    const { startHapticHold } = await import("../hapticHold");
    const hold = startHapticHold(1500);
    expect(hold.swells).toBe(false);
    expect(() => hold.stop()).not.toThrow();
    expect(tropos.startHold).not.toHaveBeenCalled();
  });

  it("swells for the hold's length on iPhone, and stops once", async () => {
    isNativePlatformMock.mockReturnValue(true);
    const { startHapticHold } = await import("../hapticHold");
    const hold = startHapticHold(1500);
    expect(hold.swells).toBe(true);
    expect(tropos.startHold).toHaveBeenCalledWith({ duration: 1.5 });
    hold.stop();
    hold.stop();
    expect(tropos.stopHold).toHaveBeenCalledTimes(1);
  });

  it("stops asking a build that has no plugin", async () => {
    isNativePlatformMock.mockReturnValue(true);
    tropos.startHold.mockImplementation(async () => {
      throw new Error("not implemented");
    });
    const { startHapticHold } = await import("../hapticHold");
    startHapticHold(1500);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(startHapticHold(1500).swells).toBe(false);
  });
});
