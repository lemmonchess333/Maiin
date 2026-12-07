import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import RecapStory, { type RecapSlide } from "../RecapStory";

const slide = (key: string): RecapSlide => ({
  key,
  label: key,
  render: () => <p>{key}</p>,
});

/* The review draws one loading card, then its cards. The bars' row used
   to be drawn only from two cards, so the header and the card dropped
   11 px as the review arrived. The row is there either way. */
describe("RecapStory — the bars' row holds its place", () => {
  it("is drawn, empty, with one card", () => {
    const { container } = render(
      <RecapStory
        eyebrow="Last week"
        slides={[slide("loading")]}
        onClose={vi.fn()}
      />
    );
    const bars = container.querySelector("[data-story-bars]") as HTMLElement;
    expect(bars).toBeTruthy();
    expect(bars.className).toContain("h-[3px]");
    expect(bars.children).toHaveLength(0);
  });

  it("holds a bar a card once there are more", () => {
    const { container } = render(
      <RecapStory
        eyebrow="Last week"
        slides={[slide("week"), slide("best"), slide("ahead")]}
        onClose={vi.fn()}
      />
    );
    const bars = container.querySelector("[data-story-bars]") as HTMLElement;
    expect(bars.className).toContain("h-[3px]");
    expect(bars.children).toHaveLength(3);
    expect(container.querySelectorAll("[data-seen]")).toHaveLength(1);
  });
});
