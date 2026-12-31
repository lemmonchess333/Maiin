/**
 * SettingsSection contract — Set1.1.
 *
 * Pin the back-arrow behaviour, accessible label, title rendering,
 * and children pass-through so a refactor can't silently break the
 * nested-page chrome the Set1 IA depends on.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const navigateMock = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual =
    await vi.importActual<typeof import("react-router-dom")>(
      "react-router-dom"
    );
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

import SettingsSection from "../SettingsSection";

function renderWith(node: React.ReactElement) {
  return render(<MemoryRouter>{node}</MemoryRouter>);
}

describe("SettingsSection — page chrome", () => {
  it("renders the title as a top-level h1", () => {
    renderWith(<SettingsSection title="Training">child</SettingsSection>);
    expect(
      screen.getByRole("heading", { level: 1, name: /training/i })
    ).toBeInTheDocument();
  });

  it("renders the optional subtitle when provided", () => {
    renderWith(
      <SettingsSection title="Training" subtitle="Programme structure">
        child
      </SettingsSection>
    );
    expect(screen.getByText(/Programme structure/i)).toBeInTheDocument();
  });

  it("omits the subtitle block when not provided", () => {
    renderWith(<SettingsSection title="Training">child</SettingsSection>);
    // Only the title paragraph should be inside the header. No empty
    // subtitle paragraph rendered.
    const header = screen.getByRole("heading", { level: 1 }).closest("header");
    expect(header?.querySelectorAll("p").length).toBe(0);
  });

  it("renders children below the header", () => {
    renderWith(
      <SettingsSection title="Training">
        <div data-testid="content">section body</div>
      </SettingsSection>
    );
    expect(screen.getByTestId("content")).toBeInTheDocument();
  });
});

describe("SettingsSection — back-arrow behaviour", () => {
  it("renders a back-arrow button labelled 'Back to settings'", () => {
    renderWith(<SettingsSection title="Training">child</SettingsSection>);
    expect(
      screen.getByRole("button", { name: /Back to settings/i })
    ).toBeInTheDocument();
  });

  it("replaces a deep link with the index, keeping Back out of the detail", () => {
    navigateMock.mockClear();
    renderWith(<SettingsSection title="Training">child</SettingsSection>);
    fireEvent.click(screen.getByRole("button", { name: /Back to settings/i }));
    // Always /settings — deeplinks from Programme should pop to the
    // index, not back to Programme.
    expect(navigateMock).toHaveBeenCalledWith("/settings", { replace: true });
  });

  it("reuses the index that opened the section and its scroll position", () => {
    navigateMock.mockClear();
    render(
      <MemoryRouter
        initialEntries={[
          "/settings",
          { pathname: "/settings/privacy", state: { fromSettings: true } },
        ]}
      >
        <SettingsSection title="Social & privacy" />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: /Back to settings/i }));
    expect(navigateMock).toHaveBeenCalledWith(-1);
  });

  it("keeps a section's explicit destination ahead of the index", () => {
    navigateMock.mockClear();
    renderWith(
      <SettingsSection title="Nutrition" backTo="/food" backLabel="Food" />
    );
    fireEvent.click(screen.getByRole("button", { name: /Back to food/i }));
    expect(navigateMock).toHaveBeenCalledWith("/food", { replace: true });
  });

  it("back button meets the 44px touch-target floor", () => {
    renderWith(<SettingsSection title="Training">child</SettingsSection>);
    const btn = screen.getByRole("button", { name: /Back to settings/i });
    expect(btn.className).toContain("size-[44px]");
  });
});
