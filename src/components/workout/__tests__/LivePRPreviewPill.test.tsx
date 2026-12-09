import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { liveSetPRPreview, type PRMap } from "@/lib/prTracking";

const h = vi.hoisted(() => ({
  haptic: vi.fn(),
  liftUnit: "kg" as "kg" | "lb",
}));

vi.mock("@/lib/haptic", () => ({ haptic: h.haptic }));
vi.mock("@/hooks/useLiftUnit", () => ({ useLiftUnit: () => h.liftUnit }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));

import LivePRPreviewPill from "../LivePRPreviewPill";

const PR_MAP: PRMap = {
  "Bench Press": {
    "1rm": null,
    "3rm": null,
    "5rm": { weight: 90, reps: 5, date: "2026-11-10" },
    "8rm": { weight: 80, reps: 8, date: "2026-11-01" },
    "10rm": null,
  },
};

const COUNTS = { "Bench Press": 4 };

beforeEach(() => {
  h.haptic.mockClear();
  h.liftUnit = "kg";
});

afterEach(cleanup);

describe("liveSetPRPreview", () => {
  it("returns the beaten previous best when dialed load/reps exceed the exercise PR", () => {
    const preview = liveSetPRPreview({
      exerciseName: "Bench Press",
      setType: "working",
      repUnit: "reps",
      weight: 92.5,
      reps: 5,
      prMap: PR_MAP,
      sessionCounts: COUNTS,
    });
    expect(preview).toEqual({
      previousBest: { weight: 90, reps: 5, date: "2026-11-10" },
      bucket: "5rm",
    });
  });

  it("stays null when below or tied with the best, on warm-ups, timed holds, completed sets, or <3 sessions", () => {
    expect(
      liveSetPRPreview({
        exerciseName: "Bench Press",
        setType: "working",
        weight: 90,
        reps: 5,
        prMap: PR_MAP,
        sessionCounts: COUNTS,
      })
    ).toBeNull();
    expect(
      liveSetPRPreview({
        exerciseName: "Bench Press",
        setType: "warmup",
        weight: 100,
        reps: 5,
        prMap: PR_MAP,
        sessionCounts: COUNTS,
      })
    ).toBeNull();
    expect(
      liveSetPRPreview({
        exerciseName: "Bench Press",
        setType: "working",
        repUnit: "seconds",
        weight: 100,
        reps: 30,
        prMap: PR_MAP,
        sessionCounts: COUNTS,
      })
    ).toBeNull();
    expect(
      liveSetPRPreview({
        exerciseName: "Bench Press",
        setType: "working",
        weight: 100,
        reps: 5,
        completed: true,
        prMap: PR_MAP,
        sessionCounts: COUNTS,
      })
    ).toBeNull();
    expect(
      liveSetPRPreview({
        exerciseName: "Bench Press",
        setType: "working",
        weight: 100,
        reps: 5,
        prMap: PR_MAP,
        sessionCounts: { "Bench Press": 2 },
      })
    ).toBeNull();
  });

  it("does not fire on a bucket-first set that does not beat the overall exercise best", () => {
    // 60 kg × 10 (e1RM 80 kg) is the first 10rm bucket entry, but below 90 × 5 (105 kg).
    expect(
      liveSetPRPreview({
        exerciseName: "Bench Press",
        setType: "working",
        weight: 60,
        reps: 10,
        prMap: PR_MAP,
        sessionCounts: COUNTS,
      })
    ).toBeNull();
  });
});

describe("LivePRPreviewPill", () => {
  const PREVIEW = {
    previousBest: { weight: 90, reps: 5, date: "2026-11-10" },
    bucket: "5rm" as const,
  };

  it("renders the beaten best without firing a haptic on initial mount", () => {
    render(
      <LivePRPreviewPill
        setKey="0:0"
        exerciseId="bench-press"
        preview={PREVIEW}
      />
    );
    expect(screen.getByTestId("live-pr-preview")).toHaveTextContent(
      /New best if completed · beats 90 kg × 5/
    );
    expect(h.haptic).not.toHaveBeenCalled();
  });

  it("fires one select haptic when the same set crosses into PR territory, and none when switching sets", () => {
    const { rerender } = render(
      <LivePRPreviewPill setKey="0:0" exerciseId="bench-press" preview={null} />
    );
    expect(screen.queryByTestId("live-pr-preview")).toBeNull();

    // Stepping up on the same set triggers a single detent.
    rerender(
      <LivePRPreviewPill
        setKey="0:0"
        exerciseId="bench-press"
        preview={PREVIEW}
      />
    );
    expect(screen.getByTestId("live-pr-preview")).toBeInTheDocument();
    expect(h.haptic).toHaveBeenCalledTimes(1);
    expect(h.haptic).toHaveBeenCalledWith("select");

    // Switching to another set already prefilled above PR does not buzz.
    h.haptic.mockClear();
    rerender(
      <LivePRPreviewPill
        setKey="0:1"
        exerciseId="bench-press"
        preview={PREVIEW}
      />
    );
    expect(h.haptic).not.toHaveBeenCalled();
  });
});
