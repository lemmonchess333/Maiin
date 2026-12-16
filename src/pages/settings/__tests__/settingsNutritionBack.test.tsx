import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const h = vi.hoisted(() => ({
  profile: {
    uid: "u1",
    weightKg: 75,
    heightCm: 175,
    age: 28,
    activityLevel: "moderate",
    goalWeightKg: 75,
  } as Record<string, unknown> | null,
  updateProfile: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1" },
    profile: h.profile,
    updateProfile: h.updateProfile,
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
  default: (props: {
    age: number;
    activityLevel: string;
    goalWeightKg: number;
  }) => (
    <div
      data-testid="nutrition-section"
      data-age={props.age}
      data-activity={props.activityLevel}
      data-goal={props.goalWeightKg}
    />
  ),
}));

import SettingsNutrition from "../SettingsNutrition";

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  h.updateProfile.mockReset();
  h.profile = {
    uid: "u1",
    weightKg: 75,
    heightCm: 175,
    age: 28,
    activityLevel: "moderate",
    goalWeightKg: 75,
  };
});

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

  it("does not seed defaults or overwrite the profile when hydrating from null", () => {
    vi.useFakeTimers();
    h.profile = null;
    const { rerender } = render(
      <MemoryRouter initialEntries={["/settings/nutrition"]}>
        <Routes>
          <Route path="/settings/nutrition" element={<SettingsNutrition />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.queryByTestId("nutrition-section")).toBeNull();

    // Hydrate the real account profile after initial null mount.
    h.profile = {
      uid: "u1",
      weightKg: 88,
      heightCm: 185,
      age: 41,
      activityLevel: "active",
      goalWeightKg: 82,
      weeklyRateKg: -0.5,
    };
    rerender(
      <MemoryRouter initialEntries={["/settings/nutrition"]}>
        <Routes>
          <Route path="/settings/nutrition" element={<SettingsNutrition />} />
        </Routes>
      </MemoryRouter>
    );

    const section = screen.getByTestId("nutrition-section");
    expect(section).toHaveAttribute("data-age", "41");
    expect(section).toHaveAttribute("data-activity", "active");
    expect(section).toHaveAttribute("data-goal", "82");

    vi.advanceTimersByTime(1000);
    expect(h.updateProfile).not.toHaveBeenCalled();
  });
});
