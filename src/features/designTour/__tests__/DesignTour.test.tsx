import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import DesignTour from "../DesignTour";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => "km" }));
vi.mock("@/hooks/useLiftUnit", () => ({ useLiftUnit: () => "kg" }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));

afterEach(cleanup);
function start() {
  const close = vi.fn();
  render(
    <MemoryRouter>
      <DesignTour onClose={close} label="TestFlight · sample" />
    </MemoryRouter>
  );
  return close;
}
function click(name: RegExp) {
  fireEvent.click(screen.getByRole("button", { name }));
}
it("opens sample moments in isolation and resets measurements and meal state", () => {
  const close = start();
  click(/One missed day/);
  click(/Log a sample meal/);
  expect(screen.getByText("5-day streak")).toBeInTheDocument();
  click(/Back to tour/);
  click(/One missed day/);
  expect(screen.getByText("Keep your 3-day streak")).toBeInTheDocument();
  click(/Back to tour/);
  click(/Body measurements/);
  click(/Chest/);
  expect(screen.getByRole("button", { name: /Chest/ })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  click(/Back to tour/);
  click(/Body measurements/);
  expect(screen.getByRole("button", { name: /Waist/ })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  click(/Close tour/);
  expect(close).toHaveBeenCalledTimes(1);
});
it("keeps sample review sessions and race dates in the tour", () => {
  start();
  click(/Weekly review/);
  expect(screen.queryAllByRole("link")).toHaveLength(0);
  click(/Full Body A/);
  expect(screen.getByText(/1,620 kg lifted/)).toBeInTheDocument();
  click(/Back to tour/);
  click(/Race ticket/);
  fireEvent.click(screen.getByText("Sun 25 Apr"));
  expect(screen.getByRole("status")).toHaveTextContent("25 April 2027");
});
it("opens real awards and the guide without leaving Settings", () => {
  start();
  click(/First workout/);
  expect(screen.getByText("Your first lift")).toBeInTheDocument();
  click(/Back to tour/);
  click(/Breathing guide/);
  expect(screen.getByRole("status")).toHaveTextContent("Breathe in");
  click(/End breathing session/);
  click(/Recovery day/);
  expect(screen.getByText("Rest day")).toBeInTheDocument();
});
it("shows the real rest dial and stays off the user's workout history", () => {
  start();
  click(/Between sets/);
  expect(
    screen.getByRole("dialog", { name: "Between sets" })
  ).toBeInTheDocument();
  click(/Skip rest/);
  expect(screen.getByText("Design tour")).toBeInTheDocument();
});
it("does not expose a share action for a sample medal", async () => {
  start();
  click(/Medal upgrade/);
  click(/break the seal/i);
  expect(
    await screen.findByRole("heading", { name: /November Mileage/ })
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Share" })).toBeNull();
  click(/Done/);
  expect(screen.getByText("Design tour")).toBeInTheDocument();
});
