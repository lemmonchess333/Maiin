/**
 * The Weekly Review's run lane in the reader's unit.
 *
 * `review.training.runs.km` and `.longestKm` are stored KILOMETRES, and
 * both printed a literal `km`. A miles reader was shown the metric figure
 * on their own week — the number was right and the unit was somebody
 * else's.
 *
 * `distanceUnitGate.test.ts` could not see it. That gate matches a
 * metres→km conversion sitting within a few characters of a literal `km`,
 * and here the `/ 1000` happens in `weeklyReviewViewModel.ts` while the
 * `km` is printed in the page — so there is no arithmetic at the call site
 * for it to anchor on. An already-kilometre quantity with a hardcoded unit
 * is a shape that gate is blind to by construction.
 *
 * Both units are asserted, because a test that only checks miles passes if
 * the conversion is applied twice.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { UserProfile } from "@/lib/auth";

let mockProfile: Partial<UserProfile> | null = null;
let mockReview: unknown = null;

/* The first card's counts count up as the recap opens (DS3). These tests
   read the figures, so they run with Reduce Motion on, where each is
   plain text from the first paint. */
const motionPref = vi.hoisted(() => ({ reduce: true }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => motionPref.reduce,
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "u-1" }, profile: mockProfile }),
  useUid: () => "u-1",
}));

vi.mock("@/hooks/useWeeklyReview", () => ({
  useWeeklyReview: () => ({
    loading: false,
    review: mockReview,
    weekKey: "2026-W27",
  }),
  reviewViewedKey: (weekKey: string) => `tropos-review-viewed:${weekKey}`,
}));

/* The page renders the real `MomentumCheckinCard`, which awaits a real
   `getDoc`. Unmocked, that boots the Firestore SDK, which warns
   asynchronously ~600ms later — after these tests have finished — and
   under full-suite load that log lands while the worker's RPC is closing,
   failing the whole job with every test passing. Ported from the same
   one-liner on `WeeklyReview.trainingWhy.test.tsx`; the bare form is the
   repo's one Firestore fake (ADR-0009). */
vi.mock("firebase/firestore");

/* The week ahead reads the plan live through Home's programme reader;
   here it reads none, and the person's usual week (the profile's) shows. */
vi.mock("@/features/program/useHomeProgram", () => ({
  useHomeProgram: () => ({
    programState: null,
    loading: false,
    recentLayoff: "none",
    recentRuns: null,
    controller: null,
  }),
}));

vi.mock("@/hooks/useDismissOnce", () => ({
  useDismissOnce: () => ({ dismiss: vi.fn(), dismissed: false }),
}));

import WeeklyReview from "../WeeklyReview";
import { DistanceUnitContext } from "@/hooks/useDistanceUnit";

/* 42.2 km is the marathon, chosen so the miles figure (26.2) is one a
   reader recognises on sight — a wrong conversion is obvious rather than
   plausible. The longest run is 21.1 km / 13.1 mi for the same reason. */
const REVIEW = {
  kind: "normal",
  range: { start: "2026-06-29", end: "2026-07-05" },
  training: {
    lifts: null,
    runs: { count: 3, km: 42.2, longestKm: 21.1, planned: null },
    prsHit: null,
    days: [],
    moreThanWeekBefore: null,
  },
};

function renderAt(unit: "km" | "mi") {
  mockProfile = { preferredDistanceUnit: unit } as Partial<UserProfile>;
  mockReview = REVIEW;
  return render(
    <DistanceUnitContext value={unit}>
      <MemoryRouter>
        <WeeklyReview />
      </MemoryRouter>
    </DistanceUnitContext>
  );
}

afterEach(() => {
  cleanup();
  mockProfile = null;
  mockReview = null;
});

describe("WeeklyReview — run distances follow the reader's unit", () => {
  /* DS3's recap card sets the week's distance as a big figure over the
     words that say what it is, so the number and its unit are separate
     lines: "42.2" over "km run, longest 21.1 km". */
  it("prints kilometres for a metric reader", () => {
    renderAt("km");
    expect(screen.getByText("42.2")).toBeTruthy();
    expect(screen.getByText(/^km run, longest\s*21\.1 km$/)).toBeTruthy();
    expect(screen.queryByText(/mi\b/)).toBeNull();
  });

  it("converts for a miles reader instead of relabelling", () => {
    renderAt("mi");
    expect(screen.getByText("26.2")).toBeTruthy();
    expect(screen.getByText(/^mi run, longest\s*13\.1 mi$/)).toBeTruthy();
    // The pre-fix rendering: the metric number under a metric unit.
    expect(screen.queryByText(/42\.2/)).toBeNull();
    expect(screen.queryByText(/\bkm\b/)).toBeNull();
  });

  it("keeps the unit spaced, as the house rule requires", () => {
    // `unitTreatment.test.ts` bans "26.2mi" — worth asserting on the
    // rendered output too, since the spacing lives inside a helper here
    // rather than in the JSX the line-scanner reads.
    renderAt("mi");
    expect(screen.queryByText(/\d(mi|km)\b/)).toBeNull();
  });
});
