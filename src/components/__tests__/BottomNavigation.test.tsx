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

const reducedMotionState = vi.hoisted(() => ({ value: false }));
vi.mock("@/hooks/useReducedMotion", () => ({
  useReducedMotion: () => reducedMotionState.value,
}));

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

describe("BottomNavigation — Apple Liquid Glass spring physics & drag-to-scrub", () => {
  const originalInnerWidth = window.innerWidth;
  let now = 0;
  let rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
  let nextRafId = 1;

  function stepFrames(count: number, dtMs = 16) {
    for (let i = 0; i < count; i++) {
      now += dtMs;
      const pending = rafQueue;
      rafQueue = [];
      for (const item of pending) {
        item.cb(now);
      }
    }
  }

  beforeEach(() => {
    reducedMotionState.value = false;
    now = 1000;
    rafQueue = [];
    nextRafId = 1;

    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      rafQueue = rafQueue.filter((item) => item.id !== id);
    });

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
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("glides the droplet with velocity-driven liquid squash-stretch, edge caustics, and proximity lensing", () => {
    renderNav("/");
    const capsule = document.querySelector(".bottom-nav-frost") as HTMLElement;
    const lens = document.querySelector("[data-nav-lens]") as HTMLElement;
    const glyphs = Array.from(
      document.querySelectorAll(".bottom-nav-glyph-wrap")
    ) as HTMLElement[];

    expect(lens).not.toBeNull();
    expect(lens.style.width).toBe("20%");
    expect(lens.style.transform).toBe("translate3d(0%, 0, 0)");
    expect(capsule.style.getPropertyValue("--lens-x-pct")).toBe("10.00%");
    expect(glyphs[0].style.getPropertyValue("--lens-prox")).toBe("1.000");
    expect(glyphs[2].style.getPropertyValue("--lens-prox")).toBe("0");

    // Click Food (index 2): spring launches with liquid velocity stretch
    fireEvent.click(screen.getByRole("link", { name: "Food" }));
    expect(screen.getByTestId("route")).toHaveTextContent("/food");
    expect(haptic).toHaveBeenCalledWith("select");

    stepFrames(4);
    expect(lens.style.transform).toContain("scale(");
    expect(Number(lens.style.getPropertyValue("--lens-vx"))).toBeGreaterThan(0);

    // Let spring settle cleanly on Food (index 2 -> 200%, capsule caustic -> 50%)
    stepFrames(80);
    expect(lens.style.transform).toBe("translate3d(200%, 0, 0)");
    expect(capsule.style.getPropertyValue("--lens-x-pct")).toBe("50.00%");
    expect(glyphs[2].style.getPropertyValue("--lens-prox")).toBe("1.000");
    expect(glyphs[0].style.getPropertyValue("--lens-prox")).toBe("0");
    // Auto-sleeps with zero idle frames queued
    expect(rafQueue).toHaveLength(0);
  });

  it("snaps instantly without stretch or proximity lensing when prefers-reduced-motion is on", () => {
    reducedMotionState.value = true;
    renderNav("/");
    const lens = document.querySelector("[data-nav-lens]") as HTMLElement;
    const glyphs = Array.from(
      document.querySelectorAll(".bottom-nav-glyph-wrap")
    ) as HTMLElement[];

    expect(glyphs[0].style.getPropertyValue("--lens-prox")).toBe("0");
    fireEvent.click(screen.getByRole("link", { name: "Progress" }));
    expect(lens.style.transform).toBe("translate3d(400%, 0, 0)");
    expect(rafQueue).toHaveLength(0);
  });

  it("blooms immediately on press and materializes the lens when scrubbing from /settings", () => {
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
    stepFrames(10);

    const lens = document.querySelector("[data-nav-lens]") as HTMLElement;
    expect(lens).not.toBeNull();
    expect(lens).toHaveAttribute("data-pressed", "true");
    expect(lens).toHaveAttribute("data-scrubbing", "true");
    expect(lens.style.transform).toContain("scale(");

    fireEvent.pointerUp(track, {
      pointerId: 1,
      clientX: 175,
      clientY: 785,
    });
    expect(screen.getByTestId("route")).toHaveTextContent("/food");
  });

  it("supports horizontal thumb drag-to-scrub with haptics, preload, and trailing click suppression", () => {
    renderNav("/");
    const track = mockTrackWidth(350, 0); // 70px per cell

    fireEvent.pointerDown(track, {
      pointerId: 7,
      button: 0,
      clientX: 35,
      clientY: 785,
    });
    const lens = document.querySelector("[data-nav-lens]") as HTMLElement;
    expect(lens).toHaveAttribute("data-pressed", "true");

    // Small jitter under 8px stays out of scrub mode
    fireEvent.pointerMove(track, { pointerId: 7, clientX: 40, clientY: 785 });
    expect(lens).not.toHaveAttribute("data-scrubbing");

    // Slide to Train (index 1)
    fireEvent.pointerMove(track, { pointerId: 7, clientX: 105, clientY: 785 });
    stepFrames(6);
    expect(lens).toHaveAttribute("data-scrubbing", "true");
    expect(lens.style.transform).toContain("scale(");
    expect(haptic).toHaveBeenCalledWith("select");
    expect(preloadTab).toHaveBeenCalledWith("/program");

    // Continue sliding to Social (index 3)
    fireEvent.pointerMove(track, { pointerId: 7, clientX: 245, clientY: 785 });
    stepFrames(40);
    expect(preloadTab).toHaveBeenLastCalledWith("/social");

    // Release commits navigation to Social and settles on 300%
    fireEvent.pointerUp(track, { pointerId: 7, clientX: 245, clientY: 785 });
    expect(screen.getByTestId("route")).toHaveTextContent("/social");
    expect(lens).not.toHaveAttribute("data-scrubbing");
    stepFrames(80);
    expect(lens.style.transform).toBe("translate3d(300%, 0, 0)");

    // Trailing browser synthetic click on the starting Home link must be suppressed
    fireEvent.click(screen.getByRole("link", { name: "Home" }));
    expect(screen.getByTestId("route")).toHaveTextContent("/social");
  });

  it("yields to vertical scroll gestures and cancels cleanly on pointerCancel", () => {
    renderNav("/");
    const track = mockTrackWidth(350, 0);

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

    // Horizontal scrub cancelled mid-way does not navigate and returns to tab 0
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
    stepFrames(80);
    expect(
      (document.querySelector("[data-nav-lens]") as HTMLElement).style.transform
    ).toBe("translate3d(0%, 0, 0)");
  });

  it("softly rubber-bands the lens past the right capsule edge", () => {
    renderNav("/");
    const track = mockTrackWidth(350, 0); // 70px per cell
    fireEvent.pointerDown(track, {
      pointerId: 9,
      button: 0,
      clientX: 35,
      clientY: 785,
    });
    // Drag 70px past right edge (rawPos = 5.0 -> clamped target = 4.22)
    fireEvent.pointerMove(track, { pointerId: 9, clientX: 385, clientY: 785 });
    stepFrames(60);
    const lens = document.querySelector("[data-nav-lens]") as HTMLElement;
    const match = lens.style.transform.match(/translate3d\(([\d.]+)%/);
    expect(match).not.toBeNull();
    expect(Number(match![1])).toBeGreaterThan(415);
    expect(Number(match![1])).toBeLessThan(430);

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

  it("pins Fresnel rims, dynamic edge caustics, Chromium SVG refraction, proximity lensing, and fallbacks in CSS", () => {
    const css = readFileSync(
      resolve(process.cwd(), "src/styles/components.css"),
      "utf8"
    );
    expect(css).toMatch(/\.bottom-nav-frost::before[\s\S]*var\(--lens-x-pct/);
    expect(css).toMatch(
      /\.bottom-nav-frost\[data-refract="true"\][\s\S]*url\(#tropos-glass-capsule\)/
    );
    expect(css).toMatch(/\.bottom-nav-lens::before[\s\S]*var\(--lens-vx/);
    expect(css).toMatch(
      /\.bottom-nav-lens::after[\s\S]*mask-composite:\s*exclude/
    );
    expect(css).toMatch(
      /\.bottom-nav-lens\[data-refract="true"\][\s\S]*url\(#tropos-glass-lens\)/
    );
    expect(css).toMatch(/\.bottom-nav-glyph-wrap[\s\S]*var\(--lens-prox/);
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.bottom-nav-glyph-wrap[\s\S]*transform:\s*none/
    );
    expect(css).toMatch(
      /@media \(prefers-reduced-transparency: reduce\)[\s\S]*\.bottom-nav-pill/
    );
    expect(css).toMatch(/:root\[data-reduced-transparency\] \.bottom-nav-pill/);
    expect(css).toMatch(
      /@media \(min-width: 1024px\)[\s\S]*\.bottom-nav-frame \.bottom-nav-frost::before/
    );
  });
});
