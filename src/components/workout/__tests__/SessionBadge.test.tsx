/**
 * The badge on a finish screen, against the phone's real waiting list: one
 * whose seal was broken there is seen, whether the screen is left with the
 * badge's "Nice" or with its own Done.
 */
import { StrictMode, useSyncExternalStore } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BADGE_DEFINITIONS } from "@/features/streaks/badges";
import {
  dismissBadgeReveal,
  pendingBadgeIds,
  queueServerAwards,
  subscribePendingBadges,
} from "@/features/streaks/pendingBadgeReveals";

vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => false }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));
const UID = "lifter";
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: function useWaitingBadge() {
    const [id] = useSyncExternalStore(subscribePendingBadges, () =>
      pendingBadgeIds(UID)
    );
    const badge = BADGE_DEFINITIONS.find((b) => b.id === id);
    return {
      newBadge: badge ? { ...badge, earnedAt: "2026-12-30T08:00:00Z" } : null,
      dismissNewBadge: () => id && dismissBadgeReveal(UID, id),
    };
  },
}));
import SessionBadge from "../SessionBadge";

function earn(...ids: string[]) {
  queueServerAwards(
    UID,
    ids.map((id) => ({
      id,
      earnedAt: new Date().toISOString(),
      earnedBy: { kind: "workout", id: "w1" },
    }))
  );
}
const finishScreen = () =>
  render(
    <StrictMode>
      <SessionBadge />
    </StrictMode>
  );
const seal = () => screen.getByRole("button", { name: /break the seal/i });
const region = () => screen.getByRole("region").getAttribute("aria-label");

beforeEach(() => {
  vi.stubGlobal("AudioContext", undefined);
});
afterEach(() => {
  cleanup();
  act(() => pendingBadgeIds(UID).forEach((id) => dismissBadgeReveal(UID, id)));
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("counts a badge opened here as seen when the screen is left with Done", () => {
  earn("tonnage_100", "first_5k");
  const lift = finishScreen();
  for (let i = 0; i < 3; i++) fireEvent.click(seal());
  // Open, and still on screen to be read.
  expect(region()).toBe("Badge earned: 100 tonnes lifted");
  expect(screen.getByRole("button", { name: "Nice" })).toBeEnabled();
  expect(pendingBadgeIds(UID)).toEqual(["first_5k"]);
  lift.unmount();

  // The next session's finish shows its own.
  finishScreen();
  for (let i = 0; i < 3; i++) fireEvent.click(seal());
  expect(region()).toBe("Badge earned: First 5K");
});

it("keeps one left sealed for the next time", () => {
  earn("tonnage_100");
  const lift = finishScreen();
  fireEvent.click(seal());
  lift.unmount();
  expect(pendingBadgeIds(UID)).toEqual(["tonnage_100"]);
});

it("folds an opened badge away at Nice, and shows the next one sealed", async () => {
  earn("tonnage_100", "first_5k");
  finishScreen();
  for (let i = 0; i < 3; i++) fireEvent.click(seal());
  fireEvent.click(screen.getByRole("button", { name: "Nice" }));
  // The opened one fades out first, which a busy machine draws slowly.
  await waitFor(
    () => expect(region()).toMatch(/^New \w+ badge\. Tap the seal to open it$/),
    { timeout: 10_000 }
  );
  expect(pendingBadgeIds(UID)).toEqual(["first_5k"]);
});
