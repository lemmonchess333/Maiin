// @vitest-environment jsdom
/**
 * What a haptic keeps quiet about: a light press asked for by a tap that
 * opened another page, and everything once the person has turned haptics
 * off. `haptic.test.ts` holds what plays, and where.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Let the queued haptic play. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function stubVibrate() {
  const vibrate = vi.fn(() => true);
  Object.defineProperty(navigator, "vibrate", {
    value: vibrate,
    configurable: true,
  });
  return vibrate;
}

describe("what it keeps quiet about", () => {
  beforeEach(() => {
    vi.resetModules();
    history.replaceState(null, "", "/program");
  });
  afterEach(() => {
    localStorage.clear();
    history.replaceState(null, "", "/");
  });

  it("does not tick for a tap that opened another page", async () => {
    const vibrate = stubVibrate();
    const { haptic } = await import("../haptic");
    haptic("light");
    history.pushState(null, "", "/workout/1");
    await settle();
    expect(vibrate).not.toHaveBeenCalled();

    // The same page with another filter is a value changing.
    haptic("light");
    history.pushState(null, "", "/workout/1?range=3M");
    await settle();
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it("plays an outcome that also opens a page", async () => {
    const vibrate = stubVibrate();
    const { haptic } = await import("../haptic");
    haptic("success");
    history.pushState(null, "", "/history");
    await settle();
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it("plays nothing once the person has turned haptics off", async () => {
    const vibrate = stubVibrate();
    const { haptic } = await import("../haptic");
    const { setHapticsLevel } = await import("../hapticsPreference");
    setHapticsLevel("off");
    for (const name of ["heavy", "error", "newBest"] as const) {
      haptic(name);
      await settle();
    }
    expect(vibrate).not.toHaveBeenCalled();

    setHapticsLevel("all");
    haptic("heavy");
    await settle();
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it("plays the key moments and a failure, and no presses, at Key moments", async () => {
    const vibrate = stubVibrate();
    const { haptic } = await import("../haptic");
    const { SIGNATURES } = await import("../hapticPatterns");
    const { setHapticsLevel } = await import("../hapticsPreference");
    setHapticsLevel("key");
    const quiet = [
      ...(["light", "medium", "heavy", "soft", "rigid", "select"] as const),
      ...(["success", "warning"] as const),
      30,
      [20, 40, 20],
    ];
    for (const pattern of quiet) {
      haptic(pattern);
      await settle();
    }
    expect(vibrate).not.toHaveBeenCalled();

    haptic("error");
    await settle();
    expect(vibrate).toHaveBeenCalledOnce();
    /* Each shape is asked for once the one before it has ended, or it is
       kept out by it. */
    const start = Date.now();
    const clock = vi.spyOn(Date, "now");
    const moments = Object.keys(SIGNATURES) as (keyof typeof SIGNATURES)[];
    for (const [i, name] of moments.entries()) {
      clock.mockReturnValue(start + (i + 1) * 5000);
      haptic(name);
      await settle();
    }
    clock.mockRestore();
    expect(vibrate).toHaveBeenCalledTimes(1 + moments.length);
  });

  it("remembers the choice on the phone, and everything is the default", async () => {
    const { hapticsLevel, setHapticsLevel } =
      await import("../hapticsPreference");
    expect(hapticsLevel()).toBe("all");
    for (const level of ["off", "key", "all"] as const) {
      setHapticsLevel(level);
      expect(hapticsLevel()).toBe(level);
    }
    expect(localStorage.length).toBe(0);
  });

  it("plays a sample the person asked to feel, whatever they chose", async () => {
    const vibrate = stubVibrate();
    const { haptic } = await import("../haptic");
    const { setHapticsLevel } = await import("../hapticsPreference");
    setHapticsLevel("off");
    haptic("select", { sample: true });
    expect(vibrate).toHaveBeenCalledOnce();
  });
});
