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

describe("a lift post's hero", () => {
  it("is the drawing of the first lift done that has one", () => {
    const card = renderCard(
      liftPost([
        { name: "My Own Lift", summary: "3 × 10" },
        {
          name: "Bench Press",
          exerciseId: "bench-press",
          summary: "3 × 60 kg × 8",
        },
        {
          name: "Barbell Squat",
          exerciseId: "squat",
          summary: "3 × 80 kg × 5",
        },
      ])
    );
    const drawing = card.querySelector("img[data-lead-drawing]");
    expect(drawing?.getAttribute("src")).toMatch(
      /form-art\/bench-press\.webp$/
    );
    // In place of the muscle figure, not beside it.
    expect(
      screen.queryByRole("img", { name: "Muscles trained this session" })
    ).toBeNull();
  });

  it("finds an older post's lift by its name", () => {
    const card = renderCard(
      liftPost([{ name: "Barbell Squat", summary: "3 × 80 kg × 5" }])
    );
    expect(
      card.querySelector("img[data-lead-drawing]")?.getAttribute("src")
    ).toMatch(/form-art\/squat\.webp$/);
  });

  it("keeps the muscle figure for a post with no drawn lift", () => {
    const card = renderCard(
      liftPost([{ name: "My Own Lift", summary: "3 × 10" }])
    );
    expect(card.querySelector("img[data-lead-drawing]")).toBeNull();
    expect(
      screen.getByRole("img", { name: "Muscles trained this session" })
    ).toBeInTheDocument();
  });

  it("leads a post with no figures to lead with by its volume, said once", () => {
    const card = renderCard(
      liftPost(
        [
          {
            name: "Barbell Squat",
            exerciseId: "squat",
            summary: "3 × 60 kg × 8",
          },
        ],
        { prCount: 2 }
      )
    );
    expect(card.querySelector("img[data-lead-drawing]")).not.toBeNull();
    expect(card.querySelector("[data-lead-figure]")?.textContent).toMatch(
      /kg volume$/
    );
    expect(screen.getAllByText(/kg volume/)).toHaveLength(1);
    // Neither best is named, so the count of them stays under the rows.
    expect(screen.getAllByText("Bests")).toHaveLength(1);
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

  it("is the lead lift's set, large, with its drawing beside it and no volume above the rows", () => {
    const card = renderCard(liftPost([SQUAT, CURL]));
    expect(figure(card)).toBe("100 kg × 5");
    expect(card.querySelector("[data-lift-lead]")).toHaveTextContent(
      "Barbell Squat · 4 sets"
    );
    // The drawing of the lift the figure is of.
    expect(
      card.querySelector("img[data-lead-drawing]")?.getAttribute("src")
    ).toMatch(/form-art\/squat\.webp$/);
    // The volume is one of the figures under the rows, a step down.
    const volume = screen.getByText(/kg volume/).previousElementSibling;
    expect(volume).toHaveClass("text-xl", "text-foreground");
    expect(volume).not.toHaveClass("text-lifting");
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
    // The muscles the session trained stand in its place.
    expect(
      screen.getByRole("img", { name: "Muscles trained this session" })
    ).toBeInTheDocument();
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
    expect(figure(card)).toBe("8 reps");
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
