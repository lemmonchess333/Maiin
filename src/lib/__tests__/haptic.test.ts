/**
 * Where a haptic goes, and how many play.
 *
 * - The web: `navigator.vibrate`, with the nearest list it can play.
 * - iPhone: Tropos's plugin (`TroposHaptics`), which plays the shapes as
 *   written; a build without it gets Capacitor's Haptics, and is
 *   remembered, so the plugin is not asked again.
 * - Calls in the same moment play once, the highest ranked; a playing
 *   shape keeps out what ranks below it until it ends.
 * - Nothing throws: a haptic is a side effect.
 *
 * The module keeps state (the pending call, the quiet window, the loaded
 * plugins), so every test imports a fresh copy (`vi.resetModules`).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { SIGNATURES, shapeForList, vibrateForShape } from "../hapticPatterns";

const isNativePlatformMock = vi.fn();
vi.mock("../platform", () => ({
  isNativePlatform: () => isNativePlatformMock(),
}));

// Tropos's plugin, as `registerPlugin("TroposHaptics")` hands it back.
const tropos = {
  impact: vi.fn(async (_options: unknown) => {}),
  selection: vi.fn(async () => {}),
  notification: vi.fn(async (_options: unknown) => {}),
  play: vi.fn(async (_options: unknown) => {}),
  startHold: vi.fn(async (_options: unknown) => {}),
  stopHold: vi.fn(async () => {}),
};
const registerPluginMock = vi.fn((_name: string) => tropos);
vi.mock("@capacitor/core", () => ({
  registerPlugin: (name: string) => registerPluginMock(name),
}));

// Capacitor's plugin: the fallback.
const capacitor = {
  impact: vi.fn(async (_options: unknown) => {}),
  notification: vi.fn(async (_options: unknown) => {}),
  selectionStart: vi.fn(async () => {}),
  selectionChanged: vi.fn(async () => {}),
  selectionEnd: vi.fn(async () => {}),
  vibrate: vi.fn(async (_options: unknown) => {}),
};
vi.mock("@capacitor/haptics", () => ({ Haptics: capacitor }));

/** Let the queued haptic play, and the plugins' promises settle. */
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function stubVibrate(fn: (...args: unknown[]) => unknown = vi.fn(() => true)) {
  Object.defineProperty(navigator, "vibrate", {
    value: fn,
    configurable: true,
    writable: true,
  });
  return fn;
}

beforeEach(() => {
  vi.resetModules();
  isNativePlatformMock.mockReset();
  registerPluginMock.mockClear();
  for (const spy of [...Object.values(tropos), ...Object.values(capacitor)])
    spy.mockReset().mockImplementation(async () => {});
});

afterEach(() => {
  delete (navigator as unknown as Record<string, unknown>).vibrate;
  vi.restoreAllMocks();
});

describe("on the web", () => {
  beforeEach(() => {
    isNativePlatformMock.mockReturnValue(false);
    stubVibrate();
  });

  it.each([
    ["light", 10],
    ["medium", 25],
    ["heavy", 50],
    ["soft", 8],
    ["rigid", 14],
    ["select", 5],
    ["success", [10, 50, 10]],
    ["warning", [30, 40, 30]],
    ["error", [50, 30, 50]],
  ] as const)("%s vibrates %j", async (name, expected) => {
    const { haptic } = await import("../haptic");
    haptic(name);
    await settle();
    expect(navigator.vibrate).toHaveBeenCalledWith(expected);
  });

  it("is a light press with no name", async () => {
    const { haptic } = await import("../haptic");
    haptic();
    await settle();
    expect(navigator.vibrate).toHaveBeenCalledWith(10);
  });

  it("reads a length as a press of that weight", async () => {
    const { haptic } = await import("../haptic");
    haptic(100);
    await settle();
    expect(navigator.vibrate).toHaveBeenCalledWith(50);
  });

  it("passes an on/off list through as it is", async () => {
    const { haptic } = await import("../haptic");
    haptic([20, 10, 30]);
    await settle();
    expect(navigator.vibrate).toHaveBeenCalledWith([20, 10, 30]);
  });

  it("plays a shape as the nearest list", async () => {
    const { haptic } = await import("../haptic");
    haptic("setLogged");
    await settle();
    expect(navigator.vibrate).toHaveBeenCalledWith(
      vibrateForShape(SIGNATURES.setLogged)
    );
  });

  it("never asks either plugin", async () => {
    const { haptic } = await import("../haptic");
    haptic("finish");
    await settle();
    expect(registerPluginMock).not.toHaveBeenCalled();
    expect(capacitor.impact).not.toHaveBeenCalled();
  });

  it("does nothing, and does not throw, where nothing vibrates", async () => {
    delete (navigator as unknown as Record<string, unknown>).vibrate;
    const { haptic } = await import("../haptic");
    expect(() => haptic("light")).not.toThrow();
    await settle();
  });

  it("swallows a vibrate that throws", async () => {
    stubVibrate(() => {
      throw new Error("vibrate explosion");
    });
    const { haptic } = await import("../haptic");
    expect(() => haptic("medium")).not.toThrow();
    await settle();
  });
});

describe("one haptic a moment", () => {
  beforeEach(() => {
    isNativePlatformMock.mockReturnValue(false);
    stubVibrate();
  });

  it("plays calls made together once, the highest ranked", async () => {
    // A segmented control ticks as its value changes, and its caller
    // taps in the same handler: one tick.
    const { haptic } = await import("../haptic");
    haptic("light");
    haptic("select");
    await settle();
    expect(navigator.vibrate).toHaveBeenCalledTimes(1);
    expect(navigator.vibrate).toHaveBeenCalledWith(5);
  });

  it("lets a set's clunk win over the rest timer starting with it", async () => {
    const { haptic } = await import("../haptic");
    haptic("setLogged");
    haptic(50);
    await settle();
    expect(navigator.vibrate).toHaveBeenCalledTimes(1);
    expect(navigator.vibrate).toHaveBeenCalledWith(
      vibrateForShape(SIGNATURES.setLogged)
    );
  });

  it("keeps a press out while a finish is playing, and lets it in after", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const { haptic } = await import("../haptic");
    haptic("finish");
    await settle();
    now.mockReturnValue(1_000_200);
    haptic("light");
    await settle();
    expect(navigator.vibrate).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_001_000);
    haptic("light");
    await settle();
    expect(navigator.vibrate).toHaveBeenCalledTimes(2);
    expect(navigator.vibrate).toHaveBeenLastCalledWith(10);
  });

  it("lets a higher shape through a lower one", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(2_000_000);
    const { haptic } = await import("../haptic");
    haptic("setLogged");
    await settle();
    now.mockReturnValue(2_000_030);
    haptic("newBest");
    await settle();
    expect(navigator.vibrate).toHaveBeenLastCalledWith(
      vibrateForShape(SIGNATURES.newBest)
    );
  });
});

describe("on iPhone, with Tropos's plugin", () => {
  beforeEach(() => {
    isNativePlatformMock.mockReturnValue(true);
    stubVibrate();
  });

  it("presses through the plugin's impact", async () => {
    const { haptic } = await import("../haptic");
    haptic("rigid");
    await settle();
    expect(registerPluginMock).toHaveBeenCalledWith("TroposHaptics");
    expect(tropos.impact).toHaveBeenCalledWith({ style: "rigid" });
  });

  it("ticks a value through selection", async () => {
    const { haptic } = await import("../haptic");
    haptic("select");
    await settle();
    expect(tropos.selection).toHaveBeenCalledTimes(1);
  });

  it("sends an outcome as a notification", async () => {
    const { haptic } = await import("../haptic");
    haptic("warning");
    await settle();
    expect(tropos.notification).toHaveBeenCalledWith({ type: "warning" });
  });

  it("plays a moment's shape as written", async () => {
    const { haptic } = await import("../haptic");
    haptic("newBest");
    await settle();
    expect(tropos.play).toHaveBeenCalledWith(SIGNATURES.newBest);
  });

  it("plays an on/off list as taps and buzzes", async () => {
    const { haptic } = await import("../haptic");
    haptic([60, 40, 60]);
    await settle();
    expect(tropos.play).toHaveBeenCalledWith(shapeForList([60, 40, 60]));
  });

  it("reads a length as a press, never a buzz of that length", async () => {
    const { haptic } = await import("../haptic");
    haptic(10);
    await settle();
    expect(tropos.impact).toHaveBeenCalledWith({ style: "light" });
    expect(capacitor.vibrate).not.toHaveBeenCalled();
  });

  it("never calls navigator.vibrate", async () => {
    const { haptic } = await import("../haptic");
    haptic("medium");
    await settle();
    expect(navigator.vibrate).not.toHaveBeenCalled();
  });
});

describe("on iPhone, in a build without Tropos's plugin", () => {
  beforeEach(() => {
    isNativePlatformMock.mockReturnValue(true);
    const missing = async () => {
      throw new Error('"TroposHaptics" plugin is not implemented on ios');
    };
    for (const spy of Object.values(tropos)) spy.mockImplementation(missing);
  });

  it("falls back to Capacitor's plugin, and stops asking for its own", async () => {
    const { haptic } = await import("../haptic");
    haptic("heavy");
    await settle();
    expect(tropos.impact).toHaveBeenCalledTimes(1);
    expect(capacitor.impact).toHaveBeenCalledWith({ style: "HEAVY" });

    haptic("light");
    await settle();
    expect(tropos.impact).toHaveBeenCalledTimes(1);
    expect(capacitor.impact).toHaveBeenLastCalledWith({ style: "LIGHT" });
  });

  it("ticks a value through Capacitor's selection calls", async () => {
    const { haptic } = await import("../haptic");
    haptic("select");
    await settle();
    expect(capacitor.selectionStart).toHaveBeenCalled();
    expect(capacitor.selectionChanged).toHaveBeenCalled();
    expect(capacitor.selectionEnd).toHaveBeenCalled();
  });

  it("plays the nearest feedback for a moment's shape", async () => {
    const { haptic } = await import("../haptic");
    haptic("finish");
    await settle();
    expect(capacitor.notification).toHaveBeenCalledWith({ type: "SUCCESS" });
  });

  it("swallows a Capacitor call that throws", async () => {
    capacitor.impact.mockImplementation(() => {
      throw new Error("plugin boom");
    });
    const { haptic } = await import("../haptic");
    expect(() => haptic("light")).not.toThrow();
    await settle();
  });
});
