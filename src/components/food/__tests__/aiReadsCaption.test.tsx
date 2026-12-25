/**
 * The day's AI reads, warned about before they run out: the real count
 * (`useScanUsage`) into the real line (`ScanQuotaIndicator`), as the Food
 * page wires them.
 *
 * Joined on purpose. Each half passed its own tests while nobody could see
 * the line: the hook called Pro "unlimited", which hid it, and a free
 * account's limit is 0, which hid it too. Only the two together show
 * whether a person can reach it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";

const plan = vi.hoisted(() => ({ isPro: true, isInTrial: false }));
vi.mock("@/lib/auth", () => ({ useUid: () => "u1", useAuth: () => ({}) }));
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/subscription", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/subscription")>()),
  useSubscription: () => plan,
}));
vi.mock("firebase/firestore");

import ScanQuotaIndicator from "../ScanQuotaIndicator";
import { useScanUsage } from "@/hooks/useScanUsage";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { scanQuotaDayKey } from "@/lib/scanQuotaDay";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";

function Line() {
  const usage = useScanUsage();
  return (
    <>
      <output>{usage.loading ? "reading" : `${usage.used} used`}</output>
      <ScanQuotaIndicator {...usage} />
    </>
  );
}

/** The line with `used` reads counted today, once the count has landed. */
async function lineAfter(used: number) {
  seedFirestore({
    "scanUsage/u1": { ai: { day: scanQuotaDayKey(), count: used } },
  });
  render(<Line />);
  await waitFor(() =>
    expect(screen.getByRole("status")).not.toHaveTextContent("reading")
  );
  return screen.queryByText(/AI reads?\b/)?.textContent ?? null;
}

beforeEach(() => {
  resetFirestore();
  Object.assign(plan, { isPro: true, isInTrial: false });
});
afterEach(cleanup);

describe("a Pro account running out of the day's reads", () => {
  it("is warned at the last one", async () => {
    expect(await lineAfter(DAILY_AI_LIMITS.pro - 1)).toMatch(
      /^1 AI read left today · resets at \d{2}:\d{2}$/
    );
  });

  it("is told how many it used and when they come back", async () => {
    expect(await lineAfter(DAILY_AI_LIMITS.pro)).toMatch(
      new RegExp(
        `^You’ve used today’s ${DAILY_AI_LIMITS.pro} AI reads · they come back at \\d{2}:\\d{2}$`
      )
    );
  });

  it("is told nothing with more than one left", async () => {
    expect(await lineAfter(DAILY_AI_LIMITS.pro - 2)).toBeNull();
  });

  it("on the trial, is warned the same", async () => {
    Object.assign(plan, { isPro: false, isInTrial: true });
    expect(await lineAfter(DAILY_AI_LIMITS.pro - 1)).toMatch(/^1 AI read left/);
  });
});

it("a free account, which has no reads to run out of, sees no line", async () => {
  Object.assign(plan, { isPro: false, isInTrial: false });
  expect(await lineAfter(0)).toBeNull();
});
