import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import RecapStory, { type RecapSlide } from "../RecapStory";

afterEach(cleanup);

const slide = (key: string, over: Partial<RecapSlide> = {}): RecapSlide => ({
  key,
  label: key,
  render: () => <p>{key}</p>,
  ...over,
});

/* The review draws one loading card, then its cards. The bars' row used
   to be drawn only from two cards, so the header and the card dropped
   11 px as the review arrived. The row is there either way. */
describe("RecapStory — the bars' row holds its place", () => {
  it("measures the real header before putting the reader back below it", () => {
    const { container, rerender } = render(
      <RecapStory
        eyebrow="Last week"
        slides={[slide("loading")]}
        onClose={vi.fn()}
      />
    );
    const head = container.querySelector<HTMLElement>("[data-story-head]")!;
    Object.defineProperty(head, "offsetHeight", { value: 141 });
    rerender(
      <RecapStory
        eyebrow="Last week · 21–27 Dec"
        visit="test:week:entry"
        slides={[slide("week"), slide("ahead")]}
        onClose={vi.fn()}
      />
    );
    expect(head.parentElement?.style.getPropertyValue("--story-head")).toBe(
      "141px"
    );
  });

  it("restores only the card that opened the session, once, in the same visit", () => {
    const story = (visit: string) => (
      <RecapStory
        eyebrow="Last week"
        visit={visit}
        slides={[
          slide("week"),
          slide("muscles", {
            render: () => (
              <a href="/workout/example" onClick={(e) => e.preventDefault()}>
                Lift
              </a>
            ),
          }),
        ]}
        onClose={vi.fn()}
      />
    );
    const panel = () => screen.getByRole("group", { name: /^muscles/ });
    const first = render(story("a:week:entry"));
    panel().scrollTop = 460;
    fireEvent.click(screen.getByText("Lift"));
    first.unmount();
    const other = render(story("b:week:entry"));
    expect(panel().scrollTop).toBe(0);
    other.unmount();
    const restored = render(story("a:week:entry"));
    expect(panel().scrollTop).toBe(460);
    expect(screen.getByRole("group", { name: /^week/ }).scrollTop).toBe(0);
    restored.unmount();
    render(story("a:week:entry"));
    expect(panel().scrollTop).toBe(0);
  });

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

/* A page on a photograph has it run up under the header, which then wears
   the photograph's dark whatever the theme, and a page without one is the
   page it always was. */
describe("RecapStory — a page on a photograph", () => {
  const story = () =>
    render(
      <RecapStory
        eyebrow="Last week"
        slides={[
          slide("week", {
            photo: true,
            action: <button type="button">Share</button>,
          }),
          slide("ahead"),
        ]}
        onClose={vi.fn()}
      />
    ).container;
  const head = () => document.querySelector<HTMLElement>("[data-story-head]")!;
  const cap = (page: string) =>
    document.querySelector<HTMLElement>(
      `section[aria-label^="${page}"] .story-cap`
    )!;

  it("draws the header over the photograph, and only there", () => {
    story();
    expect(head()).toHaveClass("dark", "on-photo");
    expect(cap("week")).toHaveAttribute("data-on-photo", "shade");
    expect(cap("ahead")).not.toHaveAttribute("data-on-photo");
    expect(document.documentElement.dataset.cover).toBe("top");
    fireEvent.click(screen.getByRole("button", { name: /next|ahead/i }));
    expect(head()).not.toHaveClass("on-photo");
    expect(document.documentElement.dataset.cover).toBeUndefined();
  });

  it("gives the page's own action a place beside Close", () => {
    story();
    const share = screen.getByRole("button", { name: "Share" });
    expect(head()).toContainElement(share);
    expect(head()).toContainElement(
      screen.getByRole("button", { name: /^close/i })
    );
    fireEvent.click(screen.getByRole("button", { name: /next|ahead/i }));
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  });

  it("hands the page back when it goes", () => {
    story();
    cleanup();
    expect(document.documentElement.dataset.cover).toBeUndefined();
  });
});

it("keeps a cover transition on its destination and hands the next swipe back to the reader", () => {
  const moved = vi.fn();
  render(
    <RecapStory
      showPrevious
      eyebrow="Last week"
      slides={[slide("week"), slide("muscles"), slide("ahead")]}
      onSlideChange={moved}
      onClose={vi.fn()}
    />
  );
  const strip = screen.getByRole("region", { name: "Weekly recap" });
  Object.defineProperty(strip, "clientWidth", { value: 390 });
  fireEvent.click(screen.getByRole("button", { name: /Jump to muscles/ }));
  // The first few scroll events still round to the page we're leaving.
  strip.scrollLeft = 12;
  fireEvent.scroll(strip);
  strip.scrollLeft = 390;
  fireEvent.scroll(strip);
  expect(moved.mock.calls).toEqual([[1]]);
  fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
  expect(moved).toHaveBeenLastCalledWith(0);
  fireEvent.pointerDown(strip);
  strip.scrollLeft = 780;
  fireEvent.scroll(strip);
  expect(moved).toHaveBeenLastCalledWith(2);
});

it("still follows a screen reader's scroll after a tap on the page already open", () => {
  const moved = vi.fn();
  render(
    <RecapStory
      eyebrow="Last week"
      slides={[slide("week"), slide("muscles"), slide("ahead")]}
      onSlideChange={moved}
      onClose={vi.fn()}
    />
  );
  const strip = screen.getByRole("region", { name: "Weekly recap" });
  Object.defineProperty(strip, "clientWidth", { value: 390 });
  fireEvent.click(screen.getByRole("button", { name: /Jump to week/ }));
  // VoiceOver scrolls the page with no finger or wheel on it.
  strip.scrollLeft = 390;
  fireEvent.scroll(strip);
  expect(moved).toHaveBeenLastCalledWith(1);
});
