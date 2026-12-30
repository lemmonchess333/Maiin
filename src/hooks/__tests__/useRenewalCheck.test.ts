/**
 * A renewal the server never heard of: RevenueCat stops telling it after
 * about 80 minutes, and someone who has paid reads as Free. The app asks
 * again when it opens, once an open and never without a purchase.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

const sync = vi.fn(async () => true);
vi.mock("@/lib/purchaseProvider", () => ({ syncMissedRenewal: () => sync() }));

let uid: string | null = "u1";
let profile: Record<string, unknown> | null = null;
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: uid ? { uid } : null, profile }),
}));

import { useRenewalCheck } from "../useRenewalCheck";

const daysFromNow = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();
const withRecord = (over: Record<string, unknown> = {}) => ({
  subscriptionTier: "pro",
  revenueCat: {
    entitlementActive: true,
    willRenew: true,
    store: "app_store",
    expiresAt: daysFromNow(-1),
    ...over,
  },
});
const settle = () => act(async () => {});
/** Leaving the app and coming back to it. */
const comeBack = () =>
  act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });

beforeEach(() => {
  sync.mockReset().mockResolvedValue(true);
  uid = "u1";
  profile = null;
});

describe("useRenewalCheck", () => {
  it("asks once when a renewing subscription's date has gone by", async () => {
    profile = withRecord();
    const { rerender } = renderHook(() => useRenewalCheck());
    await settle();
    rerender();
    profile = { ...profile };
    rerender();
    await comeBack();
    await comeBack();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it("asks again at the next open, and no sooner, when the server didn't answer", async () => {
    sync.mockResolvedValue(false);
    profile = withRecord();
    const { rerender } = renderHook(() => useRenewalCheck());
    await settle();
    rerender();
    await settle();
    expect(sync).toHaveBeenCalledTimes(1);
    await comeBack();
    expect(sync).toHaveBeenCalledTimes(2);
    sync.mockResolvedValue(true);
    await comeBack();
    await comeBack();
    expect(sync).toHaveBeenCalledTimes(3);
  });

  it("asks nothing more while an answer is on its way", async () => {
    let answer = (_ok: boolean) => {};
    sync.mockImplementation(
      () => new Promise<boolean>((resolve) => (answer = resolve))
    );
    profile = withRecord();
    renderHook(() => useRenewalCheck());
    await comeBack();
    await comeBack();
    expect(sync).toHaveBeenCalledTimes(1);
    await act(async () => answer(true));
    await comeBack();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it("asks when the date goes by between two opens", async () => {
    profile = withRecord({ expiresAt: daysFromNow(3) });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      renderHook(() => useRenewalCheck());
      await comeBack();
      expect(sync).not.toHaveBeenCalled();
      vi.setSystemTime(Date.now() + 4 * 86_400_000);
      await comeBack();
      expect(sync).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["an account with no purchase", { subscriptionTier: "free" }],
    ["a renewal still to come", withRecord({ expiresAt: daysFromNow(3) })],
    ["a cancelled subscription", withRecord({ willRenew: false })],
    ["one that has ended", withRecord({ entitlementActive: false })],
  ])("asks nothing for %s", async (_name, value) => {
    profile = value;
    renderHook(() => useRenewalCheck());
    await comeBack();
    expect(sync).not.toHaveBeenCalled();
  });

  it("asks nothing signed out", async () => {
    uid = null;
    renderHook(() => useRenewalCheck());
    await comeBack();
    expect(sync).not.toHaveBeenCalled();
  });
});
