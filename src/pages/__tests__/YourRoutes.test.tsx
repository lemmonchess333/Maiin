import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1" },
    profile: { preferredDistanceUnit: "km" },
  }),
  useUid: () => "u1",
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import YourRoutes from "../YourRoutes";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";
import { savedRunDoc } from "@/test/sessionFixtures";

const routePreview = [
  { lat: 51.5, lon: 0 },
  { lat: 51.51, lon: 0.01 },
  { lat: 51.5, lon: 0.02 },
];
const open = () =>
  render(
    <MemoryRouter>
      <YourRoutes />
    </MemoryRouter>
  );

beforeEach(resetFirestore);
afterEach(cleanup);

describe("Your routes", () => {
  it("draws every run with a trace, marks the longest, and counts the rest in words", async () => {
    seedFirestore({
      "users/u1/runs/a": savedRunDoc("2026-10-27", {
        distance: 5000,
        routePreview,
      }),
      "users/u1/runs/b": savedRunDoc("2026-10-20", {
        distance: 12000,
        routePreview,
      }),
      "users/u1/runs/belt": savedRunDoc("2026-10-19", { distance: 6000 }),
    });
    open();
    const links = await screen.findAllByRole("link", { name: /km, / });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/run/a",
      "/run/b",
    ]);
    expect(links[1]).toHaveAccessibleName(/your longest$/);
    expect(
      await screen.findByText(/2 routes.*17 km.*1 run with no route/)
    ).toBeInTheDocument();
  });

  it("says what will be here, and how to bring runs in, on day one", async () => {
    open();
    expect(
      await screen.findByText("Your routes appear here")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Add runs from another app" })
    ).toHaveAttribute("href", "/settings/account");
  });
});
