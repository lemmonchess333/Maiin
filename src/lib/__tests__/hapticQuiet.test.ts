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
    const { setHapticsEnabled } = await import("../hapticsPreference");
    setHapticsEnabled(false);
    haptic("heavy");
    await settle();
    expect(vibrate).not.toHaveBeenCalled();

    setHapticsEnabled(true);
    haptic("heavy");
    await settle();
    expect(vibrate).toHaveBeenCalledOnce();
  });
});
