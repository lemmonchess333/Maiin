/**
 * PageShell — the one page template.
 *
 * Five route pages, three header idioms, page titles hand-sized at
 * `text-xl` (the card-title tier) while the H1 token went almost unused.
 * The shell exists so a page cannot make those choices; these tests pin
 * the choices the shell makes on its behalf, and the two deliberate
 * designs it keeps as options rather than flattening.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  act,
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";

const hapticMock = vi.fn();
vi.mock("@/lib/haptic", () => ({
  haptic: (...args: unknown[]) => hapticMock(...args),
}));

import { Activity } from "react";
import { motion } from "framer-motion";
import PageShell from "@/components/ui/PageShell";
import { pageItemVariant } from "@/components/ui/pageMotion";

afterEach(cleanup);

describe("PageShell header", () => {
  it("renders the title as the page's h1 at the H1 token, not text-xl", () => {
    render(<PageShell title="Progress">x</PageShell>);
    const h1 = screen.getByRole("heading", { level: 1, name: "Progress" });
    expect(h1.className).toMatch(/\btext-h1\b/);
    expect(h1.className).not.toMatch(/\btext-xl\b/);
    expect(h1.className).toMatch(/font-extrabold/);
  });

  it("puts the eyebrow above the title, outside the heading", () => {
    // Home's date sits over "Today". It is not part of the page's name,
    // so it stays out of the h1's accessible name.
    render(
      <PageShell eyebrow="Sunday 27 September" title="Today">
        x
      </PageShell>
    );
    const h1 = screen.getByRole("heading", { level: 1, name: "Today" });
    expect(h1.className).toMatch(/\btext-h1\b/);
    const eyebrow = screen.getByText("Sunday 27 September");
    expect(eyebrow.tagName).toBe("P");
    expect(h1.contains(eyebrow)).toBe(false);
    expect(
      eyebrow.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("puts a lead control in a hidden title's place, one row with the actions", () => {
    // Social's: its hero names the screen, so the title is for readers
    // and the Together/Feed switch sits beside search and notifications.
    render(
      <PageShell
        title="Social"
        titleHidden
        lead={
          <div role="radiogroup" aria-label="Social section">
            <button type="button" role="radio" aria-checked>
              Together
            </button>
          </div>
        }
        actions={<button type="button">Search</button>}
      >
        x
      </PageShell>
    );
    const h1 = screen.getByRole("heading", { level: 1, name: "Social" });
    expect(h1.className).toMatch(/\bsr-only\b/);
    const lead = screen.getByRole("radiogroup", { name: "Social section" });
    const search = screen.getByRole("button", { name: "Search" });
    // The same row: the lead's column and the actions share one parent.
    const row = lead.parentElement!.parentElement!.parentElement!;
    expect(row.contains(search)).toBe(true);
    expect(row.parentElement!.tagName).toBe("HEADER");
  });

  it("renders subtitle and actions in their slots", () => {
    render(
      <PageShell
        title="Train"
        subtitle="Race prep · Marathon"
        actions={<button type="button">More</button>}
      >
        x
      </PageShell>
    );
    expect(screen.getByText("Race prep · Marathon")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More" })).toBeInTheDocument();
  });

  it("wraps the subtitle rather than cutting it off", () => {
    // Train's five-day split ran "Push / Pull / Legs + Upper / Lower · 5…"
    // on a 393px phone, clamped to one line.
    render(
      <PageShell title="Train" subtitle="Push / Pull / Legs + Upper / Lower">
        x
      </PageShell>
    );
    const p = screen.getByText("Push / Pull / Legs + Upper / Lower");
    expect(p.className).not.toMatch(/line-clamp|truncate|min-h-/);
  });

  it("holds the height of the longest line a switching subtitle can show", () => {
    // Train's subtitle is tab-aware and changes length. The other tab's
    // line sits in the same grid cell, unseen and unread, so the cell is
    // as tall as the longer of the two and Lift↔Run moves nothing below.
    render(
      <PageShell
        title="Train"
        subtitle="Free running · Start whenever"
        subtitleAlternates={[
          "Push / Pull / Legs + Upper / Lower · 5 days/week",
        ]}
      >
        x
      </PageShell>
    );
    const shown = screen.getByText("Free running · Start whenever");
    const held = screen.getByText(
      "Push / Pull / Legs + Upper / Lower · 5 days/week"
    );
    expect(shown.parentElement).toBe(held.parentElement);
    expect(shown.parentElement!.className).toMatch(/\bgrid\b/);
    for (const line of [shown, held]) {
      expect(line.className).toMatch(/\bcol-start-1\b/);
      expect(line.className).toMatch(/\brow-start-1\b/);
    }
    expect(shown.className).not.toMatch(/\binvisible\b/);
    expect(shown).not.toHaveAttribute("aria-hidden");
    expect(held.className).toMatch(/\binvisible\b/);
    expect(held).toHaveAttribute("aria-hidden", "true");
    expect(shown.parentElement!.className).not.toMatch(/line-clamp|truncate/);
  });

  it("keeps a hidden title as the page's h1 for screen readers", () => {
    // DS4: a screen whose hero names it draws no large title above it
    // (Home), and a reader landing on the page still meets its name.
    render(
      <PageShell title="Today" titleHidden eyebrow="Sat 7 Nov">
        x
      </PageShell>
    );
    const h1 = screen.getByRole("heading", { level: 1, name: "Today" });
    expect(h1.className).toBe("sr-only");
    expect(h1.className).not.toMatch(/text-h1/);
    expect(screen.getByText("Sat 7 Nov")).toBeInTheDocument();
  });

  it("draws every header the same plain way", () => {
    // DS3 retired Train's sport-tinted header zone: no page's header is
    // a tinted, padded block any more.
    render(<PageShell title="Train">x</PageShell>);
    const header = screen.getByRole("banner");
    expect(header.style.backgroundColor).toBe("");
    expect(header.className).not.toMatch(/rounded-2xl/);
  });

  it("puts the banner above the header, inside the page", () => {
    // Food and Train show an offline notice before the title; the slot
    // keeps it there rather than pushing it under the h1.
    render(
      <PageShell title="Food" banner={<div data-testid="offline" />}>
        <div data-testid="body" />
      </PageShell>
    );
    const banner = screen.getByTestId("offline");
    const header = screen.getByRole("banner");
    const body = screen.getByTestId("body");
    expect(
      banner.compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      header.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("forwards root props so pages keep their own responsibilities", () => {
    // Food pins its bottom padding to the safe-area token; Social and
    // History spread pull-to-refresh handlers onto the root. The shell
    // owns the header and rhythm, not those.
    render(
      <PageShell
        title="Food"
        data-testid="root"
        style={{ paddingBottom: "var(--page-bottom-pad)" }}
      >
        x
      </PageShell>
    );
    const root = screen.getByTestId("root");
    expect(root.style.paddingBottom).toBe("var(--page-bottom-pad)");
    expect(root.className).toMatch(/space-y-4/);
  });
});

/* The page starts settled, and the settle reaches every section, one
   that mounts after the page included: framer hands `initial={false}` on
   to each variant child. So no page section fades in, with or without
   Reduce Motion, and the section variants have no fade to take out. */
describe("PageShell motion", () => {
  it("draws the header and every section settled, however late it arrives", () => {
    const section = (id: string) => (
      <motion.div key={id} data-testid={id} variants={pageItemVariant}>
        {id}
      </motion.div>
    );
    const { rerender } = render(
      <PageShell title="Food">{[section("first")]}</PageShell>
    );
    rerender(
      <PageShell title="Food">{[section("first"), section("later")]}</PageShell>
    );
    for (const el of [
      screen.getByRole("banner"),
      screen.getByTestId("first"),
      screen.getByTestId("later"),
    ]) {
      expect(el.style.opacity).toBe("1");
      expect(el.style.transform).toBe("none");
    }
  });
});

describe("PageShell subtitle below the title row", () => {
  it("lays the subtitle after the title and actions, the header's full width", () => {
    render(
      <PageShell
        title="Train"
        subtitle="Week 1 · General fitness · 6 days/week"
        subtitleBelow
        actions={<button type="button">Your plan</button>}
      >
        x
      </PageShell>
    );
    const h1 = screen.getByRole("heading", { level: 1, name: "Train" });
    const line = screen.getByText("Week 1 · General fitness · 6 days/week");
    const action = screen.getByRole("button", { name: "Your plan" });
    // Not in the title's column, which sits beside the actions.
    expect(h1.parentElement!.contains(line)).toBe(false);
    // After the actions in reading order.
    expect(
      action.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("lays a summary between the subtitle and the controls, inside the header", () => {
    render(
      <PageShell
        title="Train"
        subtitle="Week 6 of 16 · Build · 3 days/week"
        subtitleBelow
        summary={<a href="/program/plan">Your plan: week 6 of 16</a>}
        controls={<button type="button">Lift</button>}
      >
        x
      </PageShell>
    );
    const line = screen.getByText("Week 6 of 16 · Build · 3 days/week");
    const summary = screen.getByRole("link", {
      name: "Your plan: week 6 of 16",
    });
    const control = screen.getByRole("button", { name: "Lift" });
    expect(summary.closest("header")).not.toBeNull();
    expect(
      line.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      summary.compareDocumentPosition(control) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("lays the controls first when they switch what the line and the summary say", () => {
    render(
      <PageShell
        title="Train"
        subtitle="Week 6 of 16 · Build · 3 days/week"
        subtitleBelow
        summary={<a href="/program/plan">Your plan: week 6 of 16</a>}
        controls={<button type="button">Lift</button>}
        controlsAbove
      >
        x
      </PageShell>
    );
    const control = screen.getByRole("button", { name: "Lift" });
    const line = screen.getByText("Week 6 of 16 · Build · 3 days/week");
    const summary = screen.getByRole("link", {
      name: "Your plan: week 6 of 16",
    });
    expect(control.closest("header")).not.toBeNull();
    expect(
      control.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      line.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // Once, not above and below.
    expect(screen.getAllByRole("button", { name: "Lift" })).toHaveLength(1);
  });
});

describe("PageShell collapsing compact header", () => {
  it("reveals a frosted compact title bar when the H1 scrolls past the top and scrolls back to top on tap", async () => {
    let observerCallback: IntersectionObserverCallback | null = null;
    const observeMock = vi.fn();
    const disconnectMock = vi.fn();
    const originalIO = globalThis.IntersectionObserver;
    class MockIO implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = "";
      readonly thresholds = [0];
      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb;
      }
      observe = observeMock;
      unobserve = vi.fn();
      disconnect = disconnectMock;
      takeRecords = () => [];
    }
    globalThis.IntersectionObserver = MockIO;
    const scrollToSpy = vi
      .spyOn(window, "scrollTo")
      .mockImplementation(() => {});
    hapticMock.mockClear();

    try {
      render(<PageShell title="Progress">x</PageShell>);
      expect(screen.queryByTestId("compact-page-header")).toBeNull();
      expect(observeMock).toHaveBeenCalledTimes(1);

      act(() => {
        observerCallback?.(
          [
            {
              isIntersecting: false,
              boundingClientRect: {
                top: -48,
                bottom: -8,
                height: 40,
                left: 0,
                right: 200,
                width: 200,
                x: 0,
                y: -48,
                toJSON: () => ({}),
              },
            } as IntersectionObserverEntry,
          ],
          {} as IntersectionObserver
        );
      });

      const bar = screen.getByTestId("compact-page-header");
      expect(bar).toBeInTheDocument();
      const topBtn = screen.getByRole("button", { name: "Scroll to top" });
      expect(topBtn).toHaveTextContent("Progress");

      fireEvent.click(topBtn);
      expect(hapticMock).toHaveBeenCalledWith("light");
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0 });

      act(() => {
        observerCallback?.(
          [
            {
              isIntersecting: true,
              boundingClientRect: {
                top: 24,
                bottom: 64,
                height: 40,
                left: 0,
                right: 200,
                width: 200,
                x: 0,
                y: 24,
                toJSON: () => ({}),
              },
            } as IntersectionObserverEntry,
          ],
          {} as IntersectionObserver
        );
      });
      await waitFor(() => {
        expect(screen.queryByTestId("compact-page-header")).toBeNull();
      });
    } finally {
      globalThis.IntersectionObserver = originalIO;
      scrollToSpy.mockRestore();
    }
  });

  it("hides the compact bar with its tab, and shows it again on return", () => {
    // Layout keeps Home, Train, Food, Social and Progress mounted in
    // <Activity>, which hides a tab by display: none on its own element.
    // The bar is portalled to the body, outside that element: scrolled
    // Train's "Train" pill, Start and veil stayed over every other tab
    // (TestFlight build 33, 18 December 2026).
    let observerCallback: IntersectionObserverCallback | null = null;
    const originalIO = globalThis.IntersectionObserver;
    class MockIO implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = "";
      readonly thresholds = [0];
      constructor(cb: IntersectionObserverCallback) {
        observerCallback = cb;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
      takeRecords = () => [];
    }
    globalThis.IntersectionObserver = MockIO;
    const keptTab = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <div data-keep-alive-tab="program">
          <PageShell title="Train" compactAction={<button>Start</button>}>
            x
          </PageShell>
        </div>
      </Activity>
    );

    try {
      const { rerender } = render(keptTab("visible"));
      act(() => {
        observerCallback?.(
          [
            {
              isIntersecting: false,
              boundingClientRect: {
                top: -48,
                bottom: -8,
                height: 40,
                left: 0,
                right: 200,
                width: 200,
                x: 0,
                y: -48,
                toJSON: () => ({}),
              },
            } as IntersectionObserverEntry,
          ],
          {} as IntersectionObserver
        );
      });
      // Displayed, not toBeVisible: the bar is still at the start of its
      // fade in here, and hiding a tab is a matter of display alone.
      const displayed = (el: Element | null): boolean =>
        !el ||
        (getComputedStyle(el).display !== "none" &&
          displayed(el.parentElement));
      expect(displayed(screen.getByTestId("compact-page-header"))).toBe(true);

      rerender(keptTab("hidden"));
      expect(displayed(screen.getByTestId("compact-page-header"))).toBe(false);

      rerender(keptTab("visible"));
      expect(displayed(screen.getByTestId("compact-page-header"))).toBe(true);
    } finally {
      globalThis.IntersectionObserver = originalIO;
    }
  });

  it("never observes or shows a compact bar when titleHidden is true", () => {
    const observeMock = vi.fn();
    const originalIO = globalThis.IntersectionObserver;
    class MockIO implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin = "";
      readonly thresholds = [0];
      observe = observeMock;
      unobserve = vi.fn();
      disconnect = vi.fn();
      takeRecords = () => [];
    }
    globalThis.IntersectionObserver = MockIO;

    try {
      render(
        <PageShell title="Today" titleHidden eyebrow="Sat 7 Nov">
          x
        </PageShell>
      );
      expect(observeMock).not.toHaveBeenCalled();
      expect(screen.queryByTestId("compact-page-header")).toBeNull();
    } finally {
      globalThis.IntersectionObserver = originalIO;
    }
  });
});

describe("PageShell atmospheric bleed", () => {
  it("renders no bleed layer when bleed is omitted or null", () => {
    const { container } = render(<PageShell title="Progress">x</PageShell>);
    expect(container.querySelector("[data-page-bleed]")).toBeNull();
  });

  it("renders the matching decorative sport bleed layer for lift and run", () => {
    const { container, rerender } = render(
      <PageShell title="Train" bleed="lift">
        x
      </PageShell>
    );
    const liftBleed = container.querySelector("[data-page-bleed='lift']");
    expect(liftBleed).not.toBeNull();
    expect(liftBleed).toHaveAttribute("aria-hidden", "true");
    expect(liftBleed).toHaveClass("page-bleed", "page-bleed--lift");

    rerender(
      <PageShell title="Train" bleed="run">
        x
      </PageShell>
    );
    const runBleed = container.querySelector("[data-page-bleed='run']");
    expect(runBleed).not.toBeNull();
    expect(runBleed).toHaveClass("page-bleed", "page-bleed--run");
  });

  it("draws its header light over a photograph, and in the page's theme otherwise", () => {
    const header = (el: HTMLElement) => el.querySelector("header");
    const { container, rerender } = render(
      <PageShell title="Home" overPhoto>
        x
      </PageShell>
    );
    expect(header(container)).toHaveClass("dark", "on-photo");
    rerender(<PageShell title="Home">x</PageShell>);
    expect(header(container)).not.toHaveClass("on-photo");
  });
});
