import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import WeeklyReviewEntry from "../WeeklyReviewEntry";

const review = vi.hoisted(() => ({ eligibility: "eligible" }));

vi.mock("@/lib/auth", () => ({ useUid: () => "u1" }));
vi.mock("@/hooks/useWeeklyReview", () => ({
  useReviewEligibility: () => ({
    eligibility: review.eligibility,
    weekKey: "2026-W49",
  }),
  reviewViewedKey: (weekKey: string) => `review-viewed-${weekKey}`,
}));
vi.mock("@/hooks/useDismissOnce", () => ({
  useDismissOnce: () => ({ dismissed: false, dismiss: () => {} }),
}));

const entry = () =>
  render(
    <MemoryRouter>
      <WeeklyReviewEntry />
    </MemoryRouter>
  );

describe("WeeklyReviewEntry", () => {
  it("links to the review while one waits", () => {
    review.eligibility = "eligible";
    entry();
    expect(screen.getByRole("link", { name: "Weekly review" })).toHaveAttribute(
      "href",
      "/review"
    );
  });

  it("draws nothing until a review is known to wait", () => {
    review.eligibility = "loading";
    const { container } = entry();
    expect(container).toBeEmptyDOMElement();
  });

  /* The link is known a moment after the week card is drawn. Its target
     is 44px (`min-h-11`), and `-my-3` gives back all of that but one line
     of its text, so the row it lands in is the height it was: at its full
     height the row grew 24px and Home's food card moved down under the
     reader's thumb. jsdom lays nothing out, so this holds the two classes
     that together make it so. */
  it("keeps its 44px target without adding height to its row", () => {
    review.eligibility = "eligible";
    entry();
    const link = screen.getByRole("link", { name: "Weekly review" });
    expect(link).toHaveClass("min-h-11", "-my-3", "text-sm");
  });
});
