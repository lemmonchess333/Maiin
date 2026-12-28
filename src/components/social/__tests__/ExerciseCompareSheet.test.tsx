/** Someone's set beside the reader's own best at the same reps: both loads,
 *  and the gap between them, in the reader's unit. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

const best = vi.hoisted(() => ({ weight: 80, reps: 8, date: "2026-12-22" }));
vi.mock("@/lib/auth", () => ({ useUid: () => "me" }));
vi.mock("@/hooks/useLiftUnit", () => ({ useLiftUnit: () => "kg" }));
vi.mock("@/hooks/useUserPRMap", () => ({
  useUserPRMap: () => ({
    prMap: { "Bench Press": { "8rm": best } },
    loading: false,
    error: null,
    retry: () => {},
  }),
}));

import ExerciseCompareSheet from "../ExerciseCompareSheet";

function sheet(kg: number, reps = 8) {
  render(
    <MemoryRouter>
      <ExerciseCompareSheet
        open
        onClose={() => {}}
        exerciseName="Bench Press"
        authorSummary=""
        authorSetCount={4}
        authorTargetReps={reps}
        authorTargetWeightKg={kg}
      />
    </MemoryRouter>
  );
}

describe("ExerciseCompareSheet", () => {
  afterEach(cleanup);

  it.each([
    [65, "+15 kg vs them"],
    [82.5, "−2.5 kg vs them"],
    [80, "Matched"],
  ])("against %s kg says %s", (kg, gap) => {
    sheet(kg);
    expect(screen.getByText("80 kg × 8")).toBeInTheDocument();
    expect(screen.getByText(gap)).toBeInTheDocument();
  });
});
