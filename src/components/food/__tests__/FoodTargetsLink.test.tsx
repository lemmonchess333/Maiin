import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const dismissToast = vi.hoisted(() => vi.fn());
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("sonner", () => ({
  toast: { dismiss: dismissToast },
}));

import FoodTargetsLink from "../FoodTargetsLink";

afterEach(() => {
  cleanup();
  dismissToast.mockReset();
});

function LocationStateProbe() {
  const { state } = useLocation();
  return <div data-testid="state">{JSON.stringify(state)}</div>;
}

describe("FoodTargetsLink", () => {
  it("deep-links to the focused nutrition editor, not the Settings list", () => {
    render(
      <MemoryRouter>
        <FoodTargetsLink />
      </MemoryRouter>
    );
    const gear = screen.getByRole("link", {
      name: /adjust nutrition targets/i,
    });
    expect(gear).toHaveAttribute("href", "/settings/nutrition");
  });

  it("is a 44px target, in px so large text cannot grow it off the row", () => {
    render(
      <MemoryRouter>
        <FoodTargetsLink />
      </MemoryRouter>
    );
    // 44px is the floor for anything tapped (DESIGN_GUIDE §0).
    expect(
      screen.getByRole("link", { name: /adjust nutrition targets/i })
    ).toHaveClass("size-[44px]");
  });

  it("passes Food back-link state and dismisses lingering toasts on tap", () => {
    render(
      <MemoryRouter initialEntries={["/food"]}>
        <Routes>
          <Route path="/food" element={<FoodTargetsLink />} />
          <Route
            path="/settings/nutrition"
            element={<LocationStateProbe />}
          />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.click(
      screen.getByRole("link", { name: /adjust nutrition targets/i })
    );
    expect(dismissToast).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("state")).toHaveTextContent(
      JSON.stringify({ backTo: "/food", backLabel: "Food" })
    );
  });
});
