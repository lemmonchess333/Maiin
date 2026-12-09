import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1" },
    profile: { uid: "u1", weightKg: 75, heightCm: 175, age: 28 },
    updateProfile: vi.fn(),
  }),
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: false }),
}));
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/hooks/useTrainingFuelData", () => ({
  useTrainingFuelData: () => ({ program: null }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/components/settings/NutritionSection", () => ({
  default: () => <div data-testid="nutrition-section" />,
}));

import SettingsNutrition from "../SettingsNutrition";

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

afterEach(cleanup);

describe("SettingsNutrition back link", () => {
  it("defaults to Settings when opened without Food origin state", () => {
    render(
      <MemoryRouter initialEntries={["/settings/nutrition"]}>
        <Routes>
          <Route path="/settings/nutrition" element={<SettingsNutrition />} />
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to settings" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/settings");
  });

  it("returns to Food when opened from Food's targets link", () => {
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/settings/nutrition",
            state: { backTo: "/food", backLabel: "Food" },
          },
        ]}
      >
        <Routes>
          <Route path="/settings/nutrition" element={<SettingsNutrition />} />
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to food" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/food");
  });
});
