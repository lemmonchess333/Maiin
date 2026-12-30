/**
 * RunControlButton: the buttons of a run under way. Pinned here: a required
 * aria-label, the word inside hidden from screen readers, the app's one
 * button shape and press, sizes in px that hold at larger text, the three
 * fills, and no glow.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { RunControlButton } from "../RunControlButton";

describe("RunControlButton — base contract", () => {
  it("renders aria-label as the accessible name", () => {
    render(
      <RunControlButton
        aria-label="Pause run"
        icon={<svg data-testid="icon" />}
      />
    );
    const btn = screen.getByRole("button", { name: "Pause run" });
    expect(btn).toBeTruthy();
  });

  it("default type=button (so it doesn't accidentally submit forms)", () => {
    render(<RunControlButton aria-label="X" icon={<svg />} />);
    expect(screen.getByRole("button").getAttribute("type")).toBe("button");
  });

  it("has the app's button shape and press, not a round one of its own", () => {
    render(<RunControlButton aria-label="X" icon={<svg />} />);
    const cls = screen.getByRole("button").className;
    expect(cls).toContain("rounded-xl");
    expect(cls).not.toContain("rounded-full");
    expect(cls).toContain("active:scale-[0.97]");
  });

  it("focus ring is present for keyboard navigation", () => {
    render(<RunControlButton aria-label="X" icon={<svg />} />);
    const cls = screen.getByRole("button").className;
    expect(cls).toContain("focus-visible:ring-2");
  });

  it("wraps the icon in aria-hidden (SR reads aria-label only)", () => {
    render(
      <RunControlButton aria-label="Pause" icon={<svg data-testid="i" />} />
    );
    const wrapper = screen.getByTestId("i").parentElement;
    expect(wrapper?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("RunControlButton — sizes", () => {
  it("lg is the default: 64px tall, to hit without looking", () => {
    render(<RunControlButton aria-label="X" icon={<svg />} />);
    expect(screen.getByRole("button").style.height).toBe("64px");
  });

  it("sm is 52px, in px so it keeps its size at larger text", () => {
    render(<RunControlButton aria-label="X" icon={<svg />} size="sm" />);
    const { height, fontSize } = screen.getByRole("button").style;
    expect(height).toBe("52px");
    expect(fontSize).toBe("15px");
  });
});

describe("RunControlButton — variants", () => {
  it("primary is white on the coral made for white text, not the run's bright one", () => {
    // `--running-fill` holds 4.5:1 under white in both themes
    // (tokenContrast.test.ts); the bright coral was 3.58:1.
    render(
      <RunControlButton aria-label="Resume" icon={<svg />} variant="primary" />
    );
    const { background, color } = screen.getByRole("button").style;
    expect(background).toBe("hsl(var(--running-fill))");
    expect(color).toBe("white");
  });

  it("neutral (default) variant has translucent white background", () => {
    render(<RunControlButton aria-label="X" icon={<svg />} />);
    const style = screen.getByRole("button").getAttribute("style") || "";
    expect(style).toMatch(/rgba\(255,\s*255,\s*255/);
  });

  it("filled is white on the dark stage", () => {
    render(<RunControlButton aria-label="X" icon={<svg />} variant="filled" />);
    expect(screen.getByRole("button").style.background).toBe(
      "hsl(var(--stage-foreground))"
    );
  });

  it("draws no glow or shadow on any variant", () => {
    // DESIGN_GUIDE §14o: the fill is the emphasis, never a light round it.
    for (const variant of ["primary", "filled", "neutral"] as const) {
      const { unmount } = render(
        <RunControlButton aria-label="X" icon={<svg />} variant={variant} />
      );
      const btn = screen.getByRole("button");
      expect(btn.style.boxShadow).toBe("");
      expect(btn.className).not.toMatch(/shadow/);
      unmount();
    }
  });
});

describe("RunControlButton — visible label (decorative)", () => {
  it("renders the word inside the button", () => {
    render(
      <RunControlButton aria-label="Pause run" label="Pause" icon={<svg />} />
    );
    expect(screen.getByRole("button")).toContainElement(
      screen.getByText("Pause")
    );
  });

  it("the visible label is aria-hidden (decorative — accessible name is aria-label)", () => {
    render(
      <RunControlButton aria-label="Pause run" label="Pause" icon={<svg />} />
    );
    const label = screen.getByText("Pause");
    expect(label.getAttribute("aria-hidden")).toBe("true");
  });

  it("omits the label element entirely when no label prop", () => {
    render(<RunControlButton aria-label="Lock" icon={<svg />} />);
    expect(screen.queryByText(/LOCK/i)).toBeNull();
  });
});

describe("RunControlButton — disabled state", () => {
  it("respects the disabled prop", () => {
    render(<RunControlButton aria-label="X" icon={<svg />} disabled />);
    expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it("applies the disabled visual class", () => {
    render(<RunControlButton aria-label="X" icon={<svg />} disabled />);
    expect(screen.getByRole("button").className).toContain(
      "disabled:opacity-50"
    );
  });
});
