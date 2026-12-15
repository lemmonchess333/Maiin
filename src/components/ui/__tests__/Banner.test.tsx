/**
 * Banner primitive tests.
 *
 * Pin the Run7 Q10 contract:
 *   - info     → role="status"  + coral 6% tint + Info icon
 *   - warning  → role="alert"   + amber 8% tint + AlertTriangle icon
 *   - No `error` variant exists (errors are toasts, not banners).
 *   - Dismissibility is opt-in via `onDismiss` — required for action-
 *     prompting banners, omitted for state-derived ones.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Banner } from "../Banner";

describe("Banner — variants", () => {
  it("info variant uses role=status (polite live region)", () => {
    render(<Banner variant="info" title="Heads up" />);
    const banner = screen.getByRole("status");
    expect(banner.textContent).toContain("Heads up");
  });

  it("warning variant uses role=alert (assertive live region)", () => {
    render(<Banner variant="warning" title="Race day passed" />);
    const banner = screen.getByRole("alert");
    expect(banner.textContent).toContain("Race day passed");
  });

  it("info variant tints surface with the running coral token at 6%", () => {
    render(<Banner variant="info" title="Recovering" />);
    const banner = screen.getByRole("status") as HTMLElement;
    // DS1b: coral 6% tint (was `${THEME.running}0F`) + ~19% border now
    // resolve via the --running token rather than inline 8-digit hex.
    expect(banner.className).toContain("bg-running/6");
    expect(banner.className).toContain("border-running/19");
    // No inline surface colour on the token path.
    expect(banner.style.background).toBe("");
  });

  it("warning variant tints surface with the semantic warning token", () => {
    render(<Banner variant="warning" title="Schedule compressed" />);
    const banner = screen.getByRole("alert") as HTMLElement;
    expect(banner.className).toContain("bg-warning-bg");
    expect(banner.className).toContain("border-warning/20");
    // No inline surface colour on the token path.
    expect(banner.style.background).toBe("");
  });
});

describe("Banner — content composition", () => {
  it("renders title + description + action in order", () => {
    render(
      <Banner
        variant="info"
        title="Recovering"
        description="3 days left until you're back to base."
        action={<button type="button">Skip early</button>}
      />
    );
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Recovering");
    expect(status).toHaveTextContent("3 days left until you're back to base.");
    expect(
      screen.getByRole("button", { name: "Skip early" })
    ).toBeInTheDocument();
  });

  it("omits the description block when description is not provided", () => {
    render(<Banner variant="info" title="No detail" />);
    // The title element is the only paragraph in the banner.
    const banner = screen.getByRole("status");
    expect(banner.querySelectorAll("p").length).toBe(1);
  });

  it("custom icon replaces the default lucide icon", () => {
    render(
      <Banner
        variant="info"
        title="With custom icon"
        icon={<span data-testid="custom-icon">★</span>}
      />
    );
    expect(screen.getByTestId("custom-icon")).toBeInTheDocument();
  });
});

describe("Banner — dismiss affordance", () => {
  it("renders no close button when onDismiss is not provided (state-derived banners)", () => {
    render(<Banner variant="info" title="State-derived" />);
    expect(
      screen.queryByRole("button", { name: /dismiss/i })
    ).not.toBeInTheDocument();
  });

  it("renders the close button when onDismiss is provided (action-prompting banners)", () => {
    const onDismiss = vi.fn();
    render(
      <Banner
        variant="warning"
        title="Race elapsed"
        onDismiss={onDismiss}
        dismissLabel="Dismiss race-elapsed banner"
      />
    );
    const closeBtn = screen.getByRole("button", {
      name: "Dismiss race-elapsed banner",
    });
    fireEvent.click(closeBtn);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("falls back to 'Dismiss' aria-label when dismissLabel is not supplied", () => {
    render(<Banner variant="info" title="Generic" onDismiss={() => {}} />);
    expect(screen.getByRole("button", { name: "Dismiss" })).toBeInTheDocument();
  });

  it("neutral variant is a quiet muted note: role=status, muted surface and icon, no domain colour", () => {
    render(
      <Banner variant="neutral" description="You're viewing cached data." />
    );
    const banner = screen.getByRole("status");
    expect(banner.className).toContain("bg-muted/60");
    expect(banner.className).not.toMatch(/running|amber/);
    expect(banner.getAttribute("style")).toBeNull();
    expect(banner).toHaveTextContent("You're viewing cached data.");
  });

  it("renders no title line when title is omitted", () => {
    // A one-line notice passes only `description`; nothing renders an
    // empty bold paragraph above it.
    const { container } = render(
      <Banner variant="neutral" description="Only this line" />
    );
    expect(container.querySelectorAll("p.font-semibold")).toHaveLength(0);
  });

  it("every variant shares the compact-card pairing, rounded-xl p-3", () => {
    // The offline notice used to carry rounded-lg px-3 py-2 beside this
    // rounded-xl p-3 — two inline-banner geometries on one app.
    for (const variant of ["info", "warning", "neutral"] as const) {
      const { unmount } = render(<Banner variant={variant} title="x" />);
      const el = screen.getByRole(variant === "warning" ? "alert" : "status");
      expect(el.className).toMatch(/\brounded-xl\b/);
      expect(el.className).toMatch(/\bp-3\b/);
      expect(el.className).toMatch(/\bgap-x-3\b/);
      unmount();
    }
  });
});
