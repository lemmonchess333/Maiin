/** The free account's line where "Race your best" stands for Pro. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const track = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "u1" }, profile: { hasUsedTrial: true } }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/paywallAnalytics", () => ({ track }));

import LiveGhostHint from "../LiveGhostHint";

afterEach(cleanup);

function Where() {
  const { pathname, search } = useLocation();
  return <p>{pathname + search}</p>;
}
const show = (raceName: string | null, onDismiss = vi.fn()) =>
  render(
    <MemoryRouter initialEntries={["/run"]}>
      <Routes>
        <Route
          path="/run"
          element={<LiveGhostHint raceName={raceName} onDismiss={onDismiss} />}
        />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );

describe("LiveGhostHint", () => {
  it("says it of the route, or of the race by name", () => {
    const { unmount } = show(null);
    expect(screen.getByRole("note")).toHaveTextContent(
      "You’ve run this route before. Race your best live with Pro"
    );
    unmount();
    show("London Marathon");
    expect(screen.getByRole("note")).toHaveTextContent(
      "You’ve run London Marathon before."
    );
  });

  it("opens the offer on this job, tagged with where it came from", () => {
    show(null);
    fireEvent.click(screen.getByRole("button", { name: "See Pro" }));
    expect(screen.getByText("/upgrade?from=live_ghost")).toBeInTheDocument();
    expect(track).toHaveBeenCalledWith("paywall_cta_clicked", {
      source: "live_ghost",
    });
  });

  it("can be put away", () => {
    const onDismiss = vi.fn();
    show(null, onDismiss);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});
