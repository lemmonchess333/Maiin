import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import BottomNavigation from "../BottomNavigation";
import type { TabIcon } from "@/components/icons/TabIcons";
import { haptic } from "@/lib/haptic";
import { preloadTab } from "@/lib/preloadTab";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/preloadTab", () => ({ preloadTab: vi.fn() }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => false }));

const StubIcon: TabIcon = ({ active, className }) => (
  <svg data-active={active ? "true" : "false"} className={className} />
);

const TABS = [
  { to: "/", icon: StubIcon, label: "Home" },
  { to: "/program", icon: StubIcon, label: "Train" },
  { to: "/food", icon: StubIcon, label: "Food" },
  { to: "/social", icon: StubIcon, label: "Social" },
  { to: "/history", icon: StubIcon, label: "Progress" },
] as const;

function NavHarness() {
  const { pathname, search } = useLocation();
  return (
    <>
      <div data-testid="route">{pathname}</div>
      <BottomNavigation
        tabs={TABS}
        pathname={pathname}
        search={search}
        socialNewActivity={false}
      />
    </>
  );
}

function renderNav(initialPath = "/") {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="*" element={<NavHarness />} />
      </Routes>
    </MemoryRouter>
  );
}

function mockTrackWidth(width = 350, left = 20) {
  const track = document.querySelector("[data-tab-bar] .touch-pan-y");
  if (!track) throw new Error("nav track not found");
  vi.spyOn(track, "getBoundingClientRect").mockReturnValue({
    x: left,
    y: 760,
    left,
    top: 760,
    right: left + width,
    bottom: 814,
    width,
    height: 54,
    toJSON: () => ({}),
  });
  return track as HTMLElement;
}

describe("BottomNavigation — Apple Liquid Glass gliding lens & drag-to-scrub", () => {
  const originalInnerWidth = window.innerWidth;

  beforeEach(() => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 390,
    });
    window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  });

  afterEach(() => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: originalInnerWidth,
    });
    vi.clearAllMocks();
  });

  it("positions the GPU gliding lens on the active tab and glides on click", () => {
    renderNav("/");
    const lens = document.querySelector("[data-nav-lens]") as HTMLElement;
    expect(lens).not.toBeNull();
    expect(lens.style.width).toBe("20%");
    expect(lens.style.transform).toBe("translate3d(0%, 0, 0)");
    expect(lens).not.toHaveAttribute("data-scrubbing");

    fireEvent.click(screen.getByRole("link", { name: "Food" }));
    expect(screen.getByTestId("route")).toHaveTextContent("/food");
    expect(haptic).toHaveBeenCalledWith("select");
    expect(lens.style.transform).toBe("translate3d(200%, 0, 0)");

    fireEvent.click(screen.getByRole("link", { name: "Progress" }));
    expect(screen.getByTestId("route")).toHaveTextContent("/history");
    expect(lens.style.transform).toBe("translate3d(400%, 0, 0)");
  });

  it("hides the lens on routes without an active tab until scrubbing", () => {
    renderNav("/settings");
    expect(document.querySelector("[data-nav-lens]")).toBeNull();

    const track = mockTrackWidth(350, 0); // 70px per tab
    fireEvent.pointerDown(track, {
      pointerId: 1,
      button: 0,
      clientX: 35,
      clientY: 785,
    });
    fireEvent.pointerMove(track, {
      pointerId: 1,
      clientX: 175, // center of Food (index 2)
      clientY: 785,
    });

    const lens = document.querySelector("[data-nav-lens]") as HTMLElement;
    expect(lens).not.toBeNull();
    expect(lens).toHaveAttribute("data-scrubbing", "true");
    expect(lens.style.transform).toContain("scale(1.05, 1.07)");

    fireEvent.pointerUp(track, {
      pointerId: 1,
      clientX: 175,
      clientY: 785,
    });
    expect(screen.getByTestId("route")).toHaveTextContent("/food");
  });

  it("supports horizontal thumb drag-to-scrub with haptics, preload, and trailing click suppression", () => {
    renderNav("/");
    const track = mockTrackWidth(350, 0); // 70px per cell: 0=35, 1=105, 2=175, 3=245, 4=315

    fireEvent.pointerDown(track, {
      pointerId: 7,
      button: 0,
      clientX: 35,
      clientY: 785,
    });

    // Small jitter under 8px stays out of scrub mode
    fireEvent.pointerMove(track, { pointerId: 7, clientX: 40, clientY: 785 });
    expect(document.querySelector("[data-nav-lens]")).not.toHaveAttribute(
      "data-scrubbing"
    );

    // Slide to Train (index 1)
    fireEvent.pointerMove(track, { pointerId: 7, clientX: 105, clientY: 785 });
    const lens = document.querySelector("[data-nav-lens]") as HTMLElement;
    expect(lens).toHaveAttribute("data-scrubbing", "true");
    expect(lens.style.transform).toBe(
      "translate3d(100%, 0, 0) scale(1.05, 1.07)"
    );
    expect(haptic).toHaveBeenCalledWith("select");
    expect(preloadTab).toHaveBeenCalledWith("/program");

    // Continue sliding to Social (index 3)
    fireEvent.pointerMove(track, { pointerId: 7, clientX: 245, clientY: 785 });
    expect(lens.style.transform).toBe(
      "translate3d(300%, 0, 0) scale(1.05, 1.07)"
    );
    expect(preloadTab).toHaveBeenLastCalledWith("/social");

    // Release commits navigation to Social
    fireEvent.pointerUp(track, { pointerId: 7, clientX: 245, clientY: 785 });
    expect(screen.getByTestId("route")).toHaveTextContent("/social");
    expect(lens).not.toHaveAttribute("data-scrubbing");
    expect(lens.style.transform).toBe("translate3d(300%, 0, 0)");

    // Trailing browser synthetic click on the starting Home link must be suppressed
    fireEvent.click(screen.getByRole("link", { name: "Home" }));
    expect(screen.getByTestId("route")).toHaveTextContent("/social");
  });

  it("yields to vertical scroll gestures and cancels cleanly on pointerCancel", () => {
    renderNav("/");
    const track = mockTrackWidth(350, 0);

    // Vertical gesture yields
    fireEvent.pointerDown(track, {
      pointerId: 2,
      button: 0,
      clientX: 35,
      clientY: 785,
    });
    fireEvent.pointerMove(track, { pointerId: 2, clientX: 38, clientY: 760 });
    fireEvent.pointerMove(track, { pointerId: 2, clientX: 175, clientY: 760 });
    expect(document.querySelector("[data-nav-lens]")).not.toHaveAttribute(
      "data-scrubbing"
    );

    // Horizontal scrub cancelled mid-way does not navigate
    fireEvent.pointerDown(track, {
      pointerId: 3,
      button: 0,
      clientX: 35,
      clientY: 785,
    });
    fireEvent.pointerMove(track, { pointerId: 3, clientX: 245, clientY: 785 });
    expect(document.querySelector("[data-nav-lens]")).toHaveAttribute(
      "data-scrubbing",
      "true"
    );
    fireEvent.pointerCancel(track, {
      pointerId: 3,
      clientX: 245,
      clientY: 785,
    });
    expect(screen.getByTestId("route")).toHaveTextContent("/");
    expect(document.querySelector("[data-nav-lens]")).not.toHaveAttribute(
      "data-scrubbing"
    );
  });

  it("softly rubber-bands the lens past the left and right capsule edges", () => {
    renderNav("/");
    const track = mockTrackWidth(350, 0); // 70px per cell
    fireEvent.pointerDown(track, {
      pointerId: 9,
      button: 0,
      clientX: 35,
      clientY: 785,
    });
    // Drag 70px past right edge (rawPos = 5.0 -> clamped = 4 + 0.22 = 4.22)
    fireEvent.pointerMove(track, { pointerId: 9, clientX: 385, clientY: 785 });
    const lens = document.querySelector("[data-nav-lens]") as HTMLElement;
    expect(lens.style.transform).toContain("translate3d(422%, 0, 0)");
    fireEvent.pointerUp(track, { pointerId: 9, clientX: 385, clientY: 785 });
    expect(screen.getByTestId("route")).toHaveTextContent("/history");
  });

  it("does not engage horizontal scrub on desktop sidebar viewports (>= 1024px)", () => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      writable: true,
      value: 1280,
    });
    renderNav("/");
    const track = mockTrackWidth(200, 0);

    fireEvent.pointerDown(track, {
      pointerId: 4,
      button: 0,
      clientX: 40,
      clientY: 120,
    });
    fireEvent.pointerMove(track, { pointerId: 4, clientX: 160, clientY: 120 });
    fireEvent.pointerUp(track, { pointerId: 4, clientX: 160, clientY: 120 });

    expect(document.querySelector("[data-nav-lens]")).not.toHaveAttribute(
      "data-scrubbing"
    );
    expect(screen.getByTestId("route")).toHaveTextContent("/");
  });

  it("pins Apple Liquid Glass optics, fallbacks, and reduced-motion rules in CSS", () => {
    const css = readFileSync(
      resolve(process.cwd(), "src/styles/components.css"),
      "utf8"
    );
    expect(css).toMatch(
      /\.bottom-nav-frost[\s\S]*backdrop-filter:\s*blur\(32px\)\s*saturate\(1\.9\)/
    );
    expect(css).toMatch(
      /\.bottom-nav-lens[\s\S]*transform var\(--ds-transition-spring\)/
    );
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.bottom-nav-lens[\s\S]*transition:\s*none/
    );
    expect(css).toMatch(
      /@media \(prefers-reduced-transparency: reduce\)[\s\S]*\.bottom-nav-pill/
    );
    expect(css).toMatch(/:root\[data-reduced-transparency\] \.bottom-nav-pill/);
    expect(css).toMatch(
      /@media \(min-width: 1024px\)[\s\S]*\.bottom-nav-frame \.bottom-nav-frost/
    );
  });
});
