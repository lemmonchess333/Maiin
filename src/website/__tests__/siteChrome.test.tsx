/**
 * The header and the foot: the menu closes when a visitor would expect it
 * to, Home's week puts the days in the header and nowhere else does, a
 * move to another page starts at its headline, and the buying pages lead
 * nowhere but back.
 */
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import WebsiteRoutes from "@/website/WebsiteRoutes";
import SiteFooter from "@/website/chrome/SiteFooter";
import SiteHeader from "@/website/chrome/SiteHeader";
import { BUYING_LINKS, FOOT_COLUMNS } from "@/website/chrome/footPages";

let cross: (day: string | null) => void;
class FakeObserver {
  callback: IntersectionObserverCallback;
  watched: Element[] = [];
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    cross = (day) =>
      callback(
        this.watched.map((target) => ({
          target,
          isIntersecting: (target as HTMLElement).dataset.day === day,
        })) as unknown as IntersectionObserverEntry[],
        this as unknown as IntersectionObserver
      );
  }
  observe(el: Element) {
    this.watched.push(el);
  }
  disconnect() {}
}

beforeAll(async () => {
  await Promise.all([
    import("@/website/pages/Home"),
    import("@/website/pages/Lifting"),
  ]);
}, 60_000);
beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", FakeObserver);
  window.scrollTo = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <WebsiteRoutes />
    </MemoryRouter>
  );

function menu() {
  const details = screen.getByLabelText("Menu").closest("details");
  if (!details) throw new Error("no menu");
  return details;
}

describe("the menu", () => {
  it("lists every page of the foot's first three columns", () => {
    render(
      <MemoryRouter>
        <SiteHeader />
      </MemoryRouter>
    );
    const links = [...menu().querySelectorAll("a")].map((a) =>
      a.getAttribute("href")
    );
    const foot = FOOT_COLUMNS.slice(0, 3).flatMap((c) =>
      c.links.map((l) => l.to)
    );
    expect([...links].sort()).toEqual([...foot].sort());
  });

  it("closes on Escape, giving the focus back, and on a press outside", () => {
    render(
      <MemoryRouter>
        <SiteHeader />
        <p>The page</p>
      </MemoryRouter>
    );
    menu().open = true;
    fireEvent.keyDown(document, { key: "Escape" });
    expect(menu().open).toBe(false);
    expect(screen.getByLabelText("Menu")).toHaveFocus();
    menu().open = true;
    fireEvent.pointerDown(menu().querySelector("a") as Element);
    expect(menu().open).toBe(true);
    fireEvent.pointerDown(screen.getByText("The page"));
    expect(menu().open).toBe(false);
  });
});

describe("a move to another page", () => {
  it("closes the menu and starts at the new page's headline", async () => {
    at("/");
    // Home's file is the site's largest, and this is the first to ask for it.
    await screen.findByRole("heading", { level: 1 }, { timeout: 10_000 });
    // The first page of a visit is the browser's to place.
    expect(screen.getByRole("heading", { level: 1 })).not.toHaveFocus();
    menu().open = true;
    fireEvent.click(within(menu()).getByRole("link", { name: "Lifting" }));
    const h1 = await screen.findByRole(
      "heading",
      { level: 1, name: "A lifting plan that remembers your last set" },
      { timeout: 10_000 }
    );
    // The headline takes the focus in an effect, just after it is drawn: on
    // a busy machine it was looked for in between.
    await waitFor(() => expect(h1).toHaveFocus());
    expect(menu().open).toBe(false);
    expect(window.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 0, behavior: "instant" })
    );
    // The header says where it is.
    expect(
      within(screen.getByRole("navigation", { name: "Main" })).getByRole(
        "link",
        { name: "Lifting" }
      )
    ).toHaveAttribute("aria-current", "page");
    // Longer than the two waits for a page above, together.
  }, 25_000);
});

describe("Home's week in the header", () => {
  const days = () => screen.queryByRole("navigation", { name: /Days/ });

  it("shows the days between Monday and Sunday, and says which one", async () => {
    at("/");
    await screen.findByRole("heading", { level: 1 });
    expect(days()).toBeNull();
    act(() => cross("wed"));
    const strip = within(days() as HTMLElement);
    const links = strip.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "#monday",
      "#tuesday",
      "#wednesday",
      "#thursday",
      "#friday",
      "#saturday",
      "#sunday",
    ]);
    // Each leads to a day there is.
    for (const link of links)
      expect(
        document.querySelector(link.getAttribute("href") ?? "")
      ).not.toBeNull();
    expect(strip.getByRole("link", { name: "Wednesday" })).toHaveAttribute(
      "aria-current",
      "location"
    );
    expect(links.map((a) => a.hasAttribute("data-reached"))).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    // Over a dark day the header is dark.
    act(() => cross("tue"));
    expect(screen.getByRole("banner")).toHaveClass("dark");
    act(() => cross(null));
    expect(days()).toBeNull();
    expect(screen.getByRole("banner")).not.toHaveClass("dark");
  });
});

describe("the buying pages' header and foot", () => {
  it("lead back to Pro, to help and to the terms, and nowhere else", () => {
    render(
      <MemoryRouter>
        <SiteHeader variant="buying" email="sam@example.com" />
        <SiteFooter variant="buying" />
      </MemoryRouter>
    );
    expect(
      screen.getAllByRole("link").map((a) => a.getAttribute("href"))
    ).toEqual(["/", "/pro", ...BUYING_LINKS.map((l) => l.to)]);
    expect(screen.getByText("sam@example.com")).toBeInTheDocument();
    expect(screen.queryByText("Get the app")).toBeNull();
  });
});
