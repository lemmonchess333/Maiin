import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import TourEntry from "../TourEntry";

const bridge = vi.hoisted(() => ({
  channel: vi.fn(),
  platform: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: bridge.platform },
  registerPlugin: (name: string) =>
    name === "TroposDistribution" ? bridge : {},
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("../DesignTour", () => ({
  default: ({ onClose }: { onClose: () => void }) => (
    <button onClick={onClose}>Close tour</button>
  ),
}));

beforeEach(() => {
  bridge.platform.mockReturnValue("ios");
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("never asks for a receipt on the web", () => {
  bridge.platform.mockReturnValue("web");
  render(<TourEntry revision="1234abcd" />);
  expect(bridge.channel).not.toHaveBeenCalled();
  expect(screen.queryByText("Design tour")).toBeNull();
});

it.each([false, "true", null])(
  "fails closed for an unverified channel %s",
  async (beta) => {
    bridge.channel.mockResolvedValue({ beta, build: "40", version: "1.3.0" });
    await act(async () => {
      render(<TourEntry revision="1234abcd" />);
    });
    expect(screen.queryByText("Design tour")).toBeNull();
  }
);

it("leaves Settings available if the bridge fails", async () => {
  bridge.channel.mockRejectedValue(new Error("unavailable"));
  await act(async () => {
    render(<TourEntry revision="1234abcd" />);
  });
  expect(screen.queryByRole("button")).toBeNull();
});

it("shows build and revision, loads the tour on demand and unmounts it on exit", async () => {
  bridge.channel.mockResolvedValue({
    beta: true,
    build: "40",
    version: "1.3.0",
  });
  render(<TourEntry revision="1234abcd" />);
  const button = await screen.findByRole("button", { name: /Design tour/ });
  expect(button).toHaveTextContent("TestFlight · 1.3.0 (40) · 1234abcd");
  expect(screen.queryByText("Close tour")).toBeNull();
  fireEvent.click(button);
  fireEvent.click(await screen.findByText("Close tour"));
  expect(screen.queryByText("Close tour")).toBeNull();
});
