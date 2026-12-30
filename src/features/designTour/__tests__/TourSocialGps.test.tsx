import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import TourGps from "../TourGps";
import TourSocial from "../TourSocial";

vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: vi.fn(() => "km"),
}));
vi.mock("@/hooks/useLiftUnit", () => ({ useLiftUnit: vi.fn(() => "kg") }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/firebase", () => ({}));
vi.mock("@/lib/auth", () => ({}));
vi.mock("@/hooks/useGPS", () => ({}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const pick = (name: string) =>
  fireEvent.click(screen.getByRole("radio", { name }));

it("uses all twelve weeks of sample posts with changing counts and no live links", () => {
  const onClose = vi.fn();
  const { container } = render(<TourSocial onClose={onClose} />);
  const grid = screen.getByTestId("training-grid");
  const rows = () =>
    within(screen.getByRole("list", { name: "Sessions" })).getAllByRole(
      "listitem"
    );
  expect(grid.querySelectorAll("[data-week]")).toHaveLength(12);
  expect(grid.querySelector("[data-sport=both]")).toBeTruthy();
  expect(rows()).toHaveLength(3);
  expect(screen.getByRole("heading")).toHaveTextContent("21–27 December");
  expect(screen.getByRole("button", { name: "Week after" })).toBeDisabled();
  expect(container.querySelector("dl")).toHaveTextContent("13.2");
  click("Week before");
  expect(rows()).toHaveLength(5);
  expect(screen.getByRole("heading")).toHaveTextContent("14–20 December");
  expect(container.querySelector("dl")).toHaveTextContent("27.4");
  expect(container.querySelector("dl")?.textContent).toContain(
    (9120).toLocaleString()
  );
  for (let i = 0; i < 10; i++) click("Week before");
  expect(screen.getByRole("button", { name: "Week before" })).toBeDisabled();
  click("Week after");
  expect(screen.queryByRole("link")).toBeNull();
  click("Finish preview");
  expect(onClose).toHaveBeenCalledOnce();
});

it("uses the same preferred units for the week's totals and its sessions", () => {
  vi.mocked(useDistanceUnit).mockReturnValueOnce("mi");
  vi.mocked(useLiftUnit).mockReturnValueOnce("lbs");
  const { container } = render(<TourSocial onClose={vi.fn()} />);
  const totals = container.querySelector("dl");
  expect(totals).toHaveTextContent("mi run8.2");
  expect(totals).toHaveTextContent("lb lifted");
  const rows = screen.getByRole("list", { name: "Sessions" });
  expect(rows).toHaveTextContent("3.9 mi");
  expect(rows).toHaveTextContent(/\d lb/);
  expect(rows).not.toHaveTextContent(/ km| kg/);
});

it("offers a local fallback at 15 seconds and can replay a captured fix", () => {
  vi.useFakeTimers();
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const save = vi.spyOn(Storage.prototype, "setItem");
  const onClose = vi.fn();
  render(<TourGps onClose={onClose} />);
  expect(screen.getByRole("status")).toHaveTextContent("Finding GPS");
  expect(screen.getByText("±45 m")).toBeVisible();
  act(() => vi.advanceTimersByTime(14999));
  expect(
    screen.queryByRole("button", { name: /Track without GPS/ })
  ).toBeNull();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByRole("status")).toHaveTextContent("Still looking");
  expect(screen.getByText("±25 m")).toBeVisible();
  act(() => vi.advanceTimersByTime(500));
  click(/Track without GPS/);
  expect(screen.getByRole("status")).toHaveTextContent("Time only");
  click("Replay search");
  pick("Found");
  expect(screen.getByRole("status")).toHaveTextContent("GPS found");
  // The scene is dark in both themes, words included.
  expect(
    screen.getByRole("status").closest(".dark.on-photo.on-stage")
  ).not.toBeNull();
  expect(screen.getByText(/±6 m/)).toBeVisible();
  act(() => vi.advanceTimersByTime(16000));
  expect(screen.getByRole("status")).toHaveTextContent("GPS found");
  click("Finish preview");
  expect(onClose).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it("keeps simulated location access and each start mode inside the tour", () => {
  const onClose = vi.fn();
  const open = vi.spyOn(window, "open");
  render(<TourGps onClose={onClose} />);
  pick("No signal");
  expect(screen.getByText(/Can’t get a GPS signal/)).toBeVisible();
  pick("Off");
  expect(screen.getByRole("status")).toHaveTextContent("Location is off");
  click("Open Settings");
  expect(open).not.toHaveBeenCalled();
  click("Simulate location on");
  expect(screen.getByRole("status")).toHaveTextContent("GPS found");
  pick("15 sec");
  click("Start now");
  expect(screen.getByText(/Timing started/)).toBeVisible();
  click("Simulate GPS fix");
  click("Replay search");
  click(/On a treadmill/);
  expect(screen.getByText(/Treadmill run/)).toBeVisible();
  click("Replay search");
  click("Cancel");
  expect(onClose).toHaveBeenCalledOnce();
});
