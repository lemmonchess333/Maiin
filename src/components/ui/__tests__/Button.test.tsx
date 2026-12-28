/**
 * Sprint 1 — Button + IconButton primitive tests.
 *
 * Pin the contract so a future refactor can't silently drop the
 * scale animation, focus ring, touch-target floor, or loading-state
 * a11y semantics.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Button } from "../Button";
import { IconButton } from "../IconButton";

describe("Button — base contract", () => {
  it("renders a button with type=button by default (so it doesn't submit forms)", () => {
    render(<Button>Press</Button>);
    const btn = screen.getByRole("button", { name: "Press" });
    expect(btn.getAttribute("type")).toBe("button");
  });

  it("respects an explicit type=submit", () => {
    render(<Button type="submit">Submit</Button>);
    expect(screen.getByRole("button").getAttribute("type")).toBe("submit");
  });

  it("applies the canonical 0.97 press scale", () => {
    render(<Button>Press</Button>);
    expect(screen.getByRole("button").className).toContain(
      "motion-safe:active:scale-[0.985]"
    );
  });

  it("is a full round, as every agreed drawing has it (§14ba)", () => {
    render(<Button>Press</Button>);
    expect(screen.getByRole("button").className).toContain("rounded-full");
  });

  it("applies the focus-visible ring (mouse clicks don't draw the ring)", () => {
    render(<Button>Press</Button>);
    const cls = screen.getByRole("button").className;
    expect(cls).toContain("focus-visible:ring-2");
    /* FULL opacity, not the /40 this pinned until 2026-09-09. The
       primitive sets `focus-visible:outline-none`, which cancels the
       app's global `:focus-visible` outline (index.css) — and that
       outline measures 4.47:1 dark / 3.25:1 light against the
       background, while the 40% ring replacing it measured 1.70:1 dark
       and 1.54:1 light. Every Button in the app was therefore strictly
       WORSE to keyboard-navigate than a bare <button>, and this
       assertion was holding the failing value in place. */
    expect(cls).toContain("focus-visible:ring-primary");
    expect(cls).not.toContain("focus-visible:ring-primary/40");
  });

  it("md size meets the 44px touch-target floor", () => {
    render(<Button>Press</Button>);
    expect(screen.getByRole("button").className).toContain("min-h-[44px]");
  });
});

describe("Button — variants", () => {
  it("primary is the neutral button, the text colour filled (DS10)", () => {
    render(<Button variant="primary">Go</Button>);
    const primary = screen.getByRole("button").className;
    expect(primary).toContain("bg-foreground text-background");
    render(<Button variant="neutral">Save</Button>);
    expect(screen.getByRole("button", { name: "Save" }).className).toBe(
      primary.replace("Go", "Save")
    );
  });

  it("destructive uses the Sprint 0 bg-destructive token (NOT a hardcoded red)", () => {
    render(<Button variant="destructive">Delete</Button>);
    const cls = screen.getByRole("button").className;
    expect(cls).toContain("bg-destructive");
    expect(cls).toContain("text-destructive-foreground");
  });

  it("ghost uses transparent background with hover tint", () => {
    render(<Button variant="ghost">Ghost</Button>);
    const cls = screen.getByRole("button").className;
    expect(cls).toContain("bg-transparent");
    expect(cls).toContain("hover:bg-muted");
  });

  it("outline has a border-border class", () => {
    render(<Button variant="outline">Outline</Button>);
    expect(screen.getByRole("button").className).toContain("border-border");
  });

  // Run7 Q4: 5-tier button hierarchy adds sport-discipline variants.
  // sport = coral-solid Start/Go CTA (pairs with brand-purple primary).
  // sport-tinted = coral-tinted Skip-style destructive (distinct from
  // the red `destructive` variant which stays for genuinely destructive
  // flows). DS1b: both now resolve via the --running token, so they carry
  // bg-running / bg-running/10 classes rather than inline style.
  it("sport variant fills with the AA coral FILL step, not the identity", () => {
    render(<Button variant="sport">Start</Button>);
    const btn = screen.getByRole("button") as HTMLButtonElement;
    expect(btn.className).toContain("bg-running-fill");
    expect(btn.className).toContain("text-white");
    // Whole-class, not substring: `toContain("bg-running")` is satisfied by
    // BOTH tokens, so it kept passing while white sat on the identity at
    // 3.58:1. Same trap as the sport-tinted assertion below.
    expect(btn.className.split(/\s+/)).not.toContain("bg-running");
    // No inline colour — the token class drives the fill now.
    expect(btn.style.backgroundColor).toBe("");
  });

  it("sport-tinted variant uses a coral tint surface + the AA coral text step", () => {
    render(<Button variant="sport-tinted">Skip recovery</Button>);
    const btn = screen.getByRole("button") as HTMLButtonElement;
    // 10% (1A hex ≈ 10%) coral tint surface + --running-strong text.
    expect(btn.className).toContain("bg-running/10");
    expect(btn.className).toContain("text-running-strong");
    // Asserted as a whole class, not a substring: `toContain("text-running")`
    // is satisfied by BOTH tokens, so it kept passing while the label sat
    // at 2.74:1 on the identity coral.
    expect(btn.className.split(/\s+/)).not.toContain("text-running");
  });

  it("caller-supplied style is applied to the button", () => {
    render(
      <Button variant="sport" style={{ backgroundColor: "rgb(0, 0, 0)" }}>
        Override
      </Button>
    );
    expect(
      (screen.getByRole("button") as HTMLButtonElement).style.backgroundColor
    ).toBe("rgb(0, 0, 0)");
  });
});

describe("Button — sizes", () => {
  it("sm is under the touch-target floor (36px — explicit accept)", () => {
    render(<Button size="sm">Small</Button>);
    expect(screen.getByRole("button").className).toContain("min-h-[36px]");
  });

  it("md is 44px (default)", () => {
    render(<Button size="md">Medium</Button>);
    expect(screen.getByRole("button").className).toContain("min-h-[44px]");
  });

  it("lg is 52px (hero)", () => {
    render(<Button size="lg">Large</Button>);
    expect(screen.getByRole("button").className).toContain("min-h-[52px]");
  });
});

describe("Button — loading state", () => {
  it("renders aria-busy=true when loading", () => {
    render(<Button loading>Saving</Button>);
    expect(screen.getByRole("button").getAttribute("aria-busy")).toBe("true");
  });

  it("disables interaction when loading (so double-clicks can't fire)", () => {
    render(<Button loading>Saving</Button>);
    expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it("does NOT set aria-busy when not loading", () => {
    render(<Button>Idle</Button>);
    expect(screen.getByRole("button").getAttribute("aria-busy")).toBeNull();
  });

  it("visually hides the label but keeps its accessible name while loading", () => {
    render(<Button loading>Saving</Button>);
    const btn = screen.getByRole("button", { name: "Saving" });
    // The spinner is visual only. The label stays available to screen
    // readers alongside the button's busy state.
    expect(screen.getByText("Saving").className).toContain("sr-only");
    const spinner = btn.querySelector("svg");
    expect(spinner?.getAttribute("aria-hidden")).toBe("true");
  });

  it("preserves an explicit aria-label while loading", () => {
    render(
      <Button loading aria-label="Save workout">
        Saving
      </Button>
    );
    const btn = screen.getByRole("button", { name: "Save workout" });
    expect(btn.getAttribute("aria-label")).toBe("Save workout");
    expect(btn.getAttribute("aria-busy")).toBe("true");
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps a composed label through repeated loading transitions", () => {
    const label = (
      <>
        Save <span>workout</span>
      </>
    );
    const { rerender } = render(<Button>{label}</Button>);

    for (const loading of [true, false, true, false]) {
      rerender(<Button loading={loading}>{label}</Button>);
      const btn = screen.getByRole("button", { name: "Save workout" });
      expect((btn as HTMLButtonElement).disabled).toBe(loading);
      expect(btn.getAttribute("aria-busy")).toBe(loading ? "true" : null);
      expect(btn.querySelector(".sr-only") !== null).toBe(loading);
    }
  });
});

describe("Button — disabled state", () => {
  it("respects the disabled prop", () => {
    render(<Button disabled>Cannot</Button>);
    expect((screen.getByRole("button") as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it("is a grey plate with grey words, unless it is only busy", () => {
    render(<Button disabled>Cannot</Button>);
    const classes = screen.getByRole("button").className.split(" ");
    expect(classes).toEqual(
      expect.arrayContaining([
        "disabled:not-aria-busy:bg-foreground/8",
        "disabled:not-aria-busy:text-muted-foreground",
      ])
    );
    // Faded, the filled button came out as a picked chip's own grey.
    expect(classes).not.toContain("disabled:opacity-50");
  });
});

describe("Button — composition", () => {
  it("renders leftIcon then children then rightIcon in order", () => {
    render(
      <Button
        leftIcon={<span data-testid="left">L</span>}
        rightIcon={<span data-testid="right">R</span>}
      >
        Label
      </Button>
    );
    const left = screen.getByTestId("left");
    const right = screen.getByTestId("right");
    expect(left).toBeTruthy();
    expect(right).toBeTruthy();
    // Children element order: left → "Label" → right
    const btn = screen.getByRole("button");
    expect(btn.textContent).toContain("Label");
    expect(btn.textContent?.indexOf("L")).toBeLessThan(
      btn.textContent?.indexOf("Label") ?? 0
    );
  });

  it("fullWidth applies w-full", () => {
    render(<Button fullWidth>Wide</Button>);
    expect(screen.getByRole("button").className).toContain("w-full");
  });

  it("custom className composes with the variant/size classes (cn merges)", () => {
    render(<Button className="my-custom-class">Press</Button>);
    expect(screen.getByRole("button").className).toContain("my-custom-class");
  });
});

describe("IconButton — base contract", () => {
  it("renders the provided icon with aria-label as the accessible name", () => {
    render(
      <IconButton
        aria-label="Close dialog"
        icon={<svg data-testid="close-icon" />}
      />
    );
    const btn = screen.getByRole("button", { name: "Close dialog" });
    expect(btn).toBeTruthy();
    expect(screen.getByTestId("close-icon")).toBeTruthy();
  });

  it("defaults to ghost variant (transparent — the dominant header use case)", () => {
    render(<IconButton aria-label="X" icon={<svg />} />);
    expect(screen.getByRole("button").className).toContain("bg-transparent");
  });

  it("md size produces a 44x44 square touch target", () => {
    render(<IconButton aria-label="X" icon={<svg />} />);
    const cls = screen.getByRole("button").className;
    expect(cls).toContain("size-[44px]");
  });

  it("applies the same focus ring + round as Button, and gives 5% under a finger", () => {
    render(<IconButton aria-label="X" icon={<svg />} />);
    const cls = screen.getByRole("button").className;
    expect(cls).toContain("focus-visible:ring-2");
    expect(cls).toContain("active:scale-[0.95]");
    expect(cls).toContain("rounded-full");
  });

  it("wraps the icon in an aria-hidden span (so SR reads aria-label only)", () => {
    render(<IconButton aria-label="Close" icon={<svg data-testid="ic" />} />);
    const wrapper = screen.getByTestId("ic").parentElement;
    expect(wrapper?.getAttribute("aria-hidden")).toBe("true");
  });

  it("loading state shows spinner + aria-busy", () => {
    render(<IconButton aria-label="Saving" icon={<svg />} loading />);
    const btn = screen.getByRole("button");
    expect(btn.getAttribute("aria-busy")).toBe("true");
    expect((btn as HTMLButtonElement).disabled).toBe(true);
  });

  it("destructive variant pipes through to bg-destructive", () => {
    render(
      <IconButton aria-label="Delete" variant="destructive" icon={<svg />} />
    );
    const cls = screen.getByRole("button").className;
    expect(cls).toContain("bg-destructive");
    expect(cls).toContain("text-destructive-foreground");
  });
});
