import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import {
  HEALTH_CONSENT_STEP,
  RUN_PLAN_STEP,
  SPORT_STEP,
} from "@/lib/onboardingDraft";
import SetupTour from "../SetupTour";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/auth", () => ({}));
vi.mock("@/lib/firebase", () => ({}));
vi.mock("@/lib/lifecycleAnalytics", () => ({}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const jump = (id: number) =>
  fireEvent.change(
    screen.getByRole("combobox", { name: "Jump to setup step" }),
    { target: { value: String(id) } }
  );
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const pick = (name: string) =>
  fireEvent.click(screen.getByRole("radio", { name }));

it("visits each hybrid step without loading an account, saving a draft or recording consent", () => {
  const save = vi.spyOn(Storage.prototype, "setItem");
  const remove = vi.spyOn(Storage.prototype, "removeItem");
  const onClose = vi.fn();
  render(<SetupTour onClose={onClose} />);
  expect(screen.getAllByRole("option")).toHaveLength(9);
  for (const title of [
    "How do you train?",
    "How often?",
    "How does running fit in?",
    "Your running plan",
    "Make the plan fit your setup",
    "Your health details",
    "Anything to work around?",
    "Start with your numbers",
    "Your first week",
  ]) {
    expect(screen.getByRole("heading", { name: title })).toBeVisible();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("button", { name: "I agree" })).toBeNull();
    click(title === "Your first week" ? "Finish preview" : "Continue");
  }
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

it("jumps directly to real controls and keeps changes only until dismissed", () => {
  const { unmount } = render(<SetupTour onClose={vi.fn()} />);
  jump(1);
  const liftDays = () =>
    within(screen.getByRole("radiogroup", { name: "Lift sessions per week" }));
  fireEvent.click(liftDays().getByRole("radio", { name: "2" }));
  jump(4);
  click("Knee");
  expect(
    screen.getByRole("region", { name: "What this changes" })
  ).toBeVisible();
  jump(7);
  expect(
    screen.getByText(/2 lifts and 3 runs, built from your answers/)
  ).toBeVisible();
  jump(1);
  expect(liftDays().getByRole("radio", { name: "2" })).toHaveAttribute(
    "aria-checked",
    "true"
  );
  unmount();
  render(<SetupTour onClose={vi.fn()} />);
  jump(1);
  expect(liftDays().getByRole("radio", { name: "3" })).toHaveAttribute(
    "aria-checked",
    "true"
  );
});

it("adapts to running-only, race, free running and strength-only choices", () => {
  render(<SetupTour onClose={vi.fn()} />);
  pick("Running first");
  expect(screen.getAllByRole("option")).toHaveLength(6);
  jump(3);
  pick("Race plan");
  click("Continue");
  expect(screen.getByRole("heading", { name: "Your race" })).toBeVisible();
  pick("5K");
  jump(7);
  expect(
    screen.getByRole("heading", { name: /12 weeks to your 5K/i })
  ).toBeVisible();
  jump(3);
  pick("Just log runs");
  expect(screen.getAllByRole("option")).toHaveLength(5);
  click("Continue");
  expect(screen.getByRole("combobox")).toHaveValue(String(HEALTH_CONSENT_STEP));
  jump(SPORT_STEP);
  pick("Strength first");
  expect(screen.getAllByRole("option")).toHaveLength(7);
  expect(
    screen.getAllByRole("option").map((o) => o.getAttribute("value"))
  ).not.toContain(String(RUN_PLAN_STEP));
});
