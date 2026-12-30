/**
 * A lift post's picture is its lead lift's drawing (owner, 2026-10-16: "Why
 * is it just the muscle groups worked? It looks silly"), smaller beside
 * what the person did, which leads the card (owner, 2026-11-28: the large
 * drawing on every post read as the same picture down the feed).
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ActivityCard from "../ActivityCard";
import type { FeedItem } from "../../../hooks/useSocialFeed";

vi.mock("../../../lib/auth", () => ({
  useAuth: () => ({ user: { uid: "viewer" }, profile: null }),
}));
vi.mock("../../../lib/socialApi", () => ({
  giveHighFive: vi.fn(),
  getKudosList: vi.fn(async () => []),
  blockUser: vi.fn(),
}));
vi.mock("../../../hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: false, loading: false }),
}));
vi.mock("../../../hooks/useBlockedUsers", () => ({
  useBlockedUsers: () => ({ addBlocked: vi.fn(), blocked: new Set() }),
}));
vi.mock("../../../hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km",
}));

function liftPost(
  exercises: Record<string, unknown>[],
  extra: Record<string, unknown> = {}
): FeedItem {
  return {
    id: "a1",
    activityId: "a1",
    authorId: "author",
    authorName: "Test Author",
    type: "workout",
    createdAt: { toDate: () => new Date() },
    kudosCount: 0,
    activity: {
      authorId: "author",
      authorName: "Test Author",
      type: "workout",
      totalVolume: 4500,
      exerciseCount: exercises.length,
      muscleGroups: ["horizontal_push"],
      exercises,
      ...extra,
    },
  } as unknown as FeedItem;
}

const renderCard = (item: FeedItem) =>
  render(
    <MemoryRouter>
      <ActivityCard feedItem={item} />
    </MemoryRouter>
  ).container;

describe("ordinary lifting feed cards", () => {
  it("does not display exercise or muscle art for ordinary sessions", () => {
    const card = renderCard(
      liftPost([
        {
          name: "Bench Press",
          exerciseId: "bench-press",
          summary: "3 × 60 kg × 8",
        },
        { name: "My Own Lift", summary: "3 × 10" },
      ])
    );
    expect(card.querySelector("[data-lift-lead]")).toBeNull();
    expect(card.querySelector("img[data-lead-drawing]")).toBeNull();
    expect(
      screen.queryByRole("img", { name: "Muscles trained this session" })
    ).toBeNull();
    expect(screen.getByText("Bench Press")).toBeVisible();
    expect(screen.getAllByText("kg volume")).toHaveLength(1);
  });

  it("keeps unnamed best counts without inventing a PR hero", () => {
    const card = renderCard(
      liftPost([{ name: "Barbell Squat", summary: "3 × 60 kg × 8" }], {
        prCount: 2,
      })
    );
    expect(card.querySelector("[data-lift-lead]")).toBeNull();
    expect(screen.getAllByText("Bests")).toHaveLength(1);
    expect(screen.getAllByText("kg volume")).toHaveLength(1);
  });
});

const SQUAT = {
  name: "Barbell Squat",
  exerciseId: "squat",
  summary: "4 × 100 kg × 5",
  setCount: 4,
  targetReps: 5,
  targetWeightKg: 100,
};
const CURL = {
  name: "Cable Curl",
  exerciseId: "cable-curl",
  summary: "3 × 20 kg × 12",
  setCount: 3,
  targetReps: 12,
  targetWeightKg: 20,
};

describe("what a lift post leads with (owner, 2026-11-28)", () => {
  const figure = (card: HTMLElement) =>
    card
      .querySelector("[data-lead-figure]")
      ?.textContent?.replace(/\u00A0/g, " ");

  it("puts compact stats before the exercise rows without a lead panel", () => {
    const card = renderCard(liftPost([SQUAT, CURL]));
    expect(figure(card)).toBeUndefined();
    expect(card.querySelector("[data-lift-lead]")).toBeNull();
    const volume = screen.getByText("kg volume").previousElementSibling;
    expect(volume).toHaveClass("text-lifting");
    const summary = card.querySelector("[data-lift-summary]");
    const row = screen.getByText("Barbell Squat");
    expect(
      (summary?.compareDocumentPosition(row) ?? 0) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Save as routine" })
    ).toBeVisible();
  });

  it("folds only a matching PR row into its hero, preserving compare and remaining rows", () => {
    const card = renderCard(
      liftPost([SQUAT, CURL], {
        activityTitle: "Leg day",
        moments: [
          { kind: "pr", exercise: "Barbell Squat", weightKg: 100, reps: 5 },
        ],
      })
    );
    expect(card.querySelector("[data-lift-lead]")).toHaveTextContent(
      "Barbell Squat · 4 sets"
    );
    expect(
      card.querySelector("[data-lift-summary]")?.textContent
    ).not.toContain("Barbell Squat");
    expect(screen.queryByText("4 × 100 kg × 5")).toBeNull();
    expect(
      screen.getByRole("button", { name: /Barbell Squat.*compare with yours/ })
    ).toBeVisible();
    expect(screen.getByText("Cable Curl")).toBeVisible();
    const hero = card.querySelector("[data-lift-lead]")!;
    expect(
      screen.getByText("Leg day").compareDocumentPosition(hero) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("keeps a separate first-set row when its figures differ from a PR", () => {
    const card = renderCard(
      liftPost([SQUAT, CURL], {
        moments: [
          { kind: "pr", exercise: "Barbell Squat", weightKg: 110, reps: 5 },
        ],
      })
    );
    expect(figure(card)).toBe("110 kg × 5");
    expect(screen.getByText("4 × 100 kg × 5")).toBeVisible();
  });

  it("keeps a superset row even when its figures match the PR", () => {
    const card = renderCard(
      liftPost([{ ...SQUAT, superset: 1 }, CURL], {
        moments: [
          { kind: "pr", exercise: "Barbell Squat", weightKg: 100, reps: 5 },
        ],
      })
    );
    expect(figure(card)).toBe("100 kg × 5");
    expect(screen.getByText("4 × 100 kg × 5")).toBeVisible();
  });

  it("is a new best, in gold, with the drawing of the lift that set it", () => {
    const card = renderCard(
      liftPost([SQUAT, CURL], {
        prCount: 1,
        moments: [
          { kind: "pr", exercise: "Cable Curl", weightKg: 22.5, reps: 12 },
        ],
      })
    );
    expect(figure(card)).toBe("22.5 kg × 12");
    expect(card.querySelector("[data-lead-figure]")).toHaveClass(
      "text-achievement-strong"
    );
    expect(card.querySelector("[data-lift-lead]")).toHaveTextContent(
      "New best"
    );
    expect(
      card.querySelector("img[data-lead-drawing]")?.getAttribute("src")
    ).toMatch(/form-art\/cable-curl\.webp$/);
    // The one best is named, so no count of bests repeats it.
    expect(screen.queryByText("Bests")).toBeNull();
  });

  it("never draws another lift beside a best whose lift has no drawing", () => {
    const card = renderCard(
      liftPost(
        [SQUAT, { ...CURL, name: "My Own Curl", exerciseId: undefined }],
        {
          moments: [
            { kind: "pr", exercise: "My Own Curl", weightKg: 22.5, reps: 12 },
          ],
        }
      )
    );
    expect(figure(card)).toBe("22.5 kg × 12");
    expect(card.querySelector("img[data-lead-drawing]")).toBeNull();
    expect(
      screen.queryByRole("img", { name: "Muscles trained this session" })
    ).toBeNull();
  });

  it("reads a bodyweight set by its reps and a hold by its seconds", () => {
    const pullUps = {
      name: "Pull-Ups",
      exerciseId: "pull-ups",
      summary: "4 × 8 BW",
      setCount: 4,
      targetReps: 8,
      targetWeightKg: 0,
    };
    const card = renderCard(liftPost([pullUps]));
    expect(figure(card)).toBeUndefined();
    expect(screen.getByText("4 × 8 BW")).toBeVisible();
  });
});

describe("a lift post's movement line", () => {
  it("is a fact line, so a narrow card never strands a dot", () => {
    // The labels were joined into one string, so at large text the line
    // could end on its dot ("Push · Pull ·"). As a MetaLine each dot is
    // held to the label after it.
    const card = renderCard(
      liftPost([{ name: "Bench Press", exerciseId: "bench-press" }], {
        muscleGroups: ["horizontal_push", "vertical_pull"],
      })
    );
    const line = Array.from(card.querySelectorAll("p")).find((p) =>
      p.querySelector("[data-meta-separator]")
    );
    expect(line?.textContent).toBe("Push · Pull");
  });
});
