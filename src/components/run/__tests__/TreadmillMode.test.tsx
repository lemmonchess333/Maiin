import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import TreadmillMode from "../TreadmillMode";
import { formatClock } from "@/utils/formatters";
import { useState, type ComponentProps } from "react";
import type { ManualDistanceDraft } from "@/lib/manualDistanceDraft";

const h = vi.hoisted(() => ({ unit: "km" as "km" | "mi" }));
vi.mock("@/hooks/useDistanceUnit", () => ({ useDistanceUnit: () => h.unit }));
afterEach(cleanup);

function Entry(
  props: Omit<
    ComponentProps<typeof TreadmillMode>,
    "distanceDraft" | "onDistanceDraftChange"
  >
) {
  const [draft, setDraft] = useState<ManualDistanceDraft | null>(null);
  return (
    <TreadmillMode
      {...props}
      distanceDraft={draft}
      onDistanceDraftChange={setDraft}
    />
  );
}

it("distinguishes elapsed time from a matching session countdown", () => {
  const props = {
    formatTime: formatClock,
    onSave: vi.fn(),
    onDiscard: vi.fn(),
    sessionGuidance: <p>30:00</p>,
  };
  const view = render(<Entry {...props} elapsed={0} />);
  expect(screen.getByText("30:00")).toBeVisible();
  const elapsed = screen.getByRole("timer", { name: "Elapsed time" });
  expect(elapsed).toHaveTextContent(/^0:00$/);
  expect(elapsed).not.toHaveTextContent(/^30:\d\d$/);
  view.rerender(<Entry {...props} elapsed={1800} />);
  expect(screen.getAllByText("30:00")).toHaveLength(2);
  expect(screen.getByRole("timer", { name: "Elapsed time" })).toHaveTextContent(
    /^30:00$/
  );
});

describe("typed run distance", () => {
  it.each([
    ["km", "3.1", 3100, "0.04", "0.05"],
    ["km", "5,2", 5200, "0,04", "0,05"],
    ["mi", "3.1", 4988.9664, "0.03", "0.04"],
  ] as const)(
    "enters %s and hands the run metres with the same 50m floor",
    (unit, value, metres, tooShort, validMinimum) => {
      h.unit = unit;
      const onSave = vi.fn();
      render(
        <Entry
          elapsed={900}
          formatTime={String}
          onSave={onSave}
          onDiscard={vi.fn()}
        />
      );
      const input = screen.getByRole("textbox", {
        name: "Distance from treadmill",
      });
      const save = screen.getByRole("button", { name: "Save treadmill run" });
      expect(screen.getByText(unit)).toBeInTheDocument();
      expect(save).toBeDisabled();
      fireEvent.change(input, { target: { value: tooShort } });
      expect(save).toBeDisabled();
      expect(input).toHaveAttribute("aria-invalid", "true");
      // "5," on the way to "5,2" is not a wrong distance yet.
      fireEvent.change(input, { target: { value: value.slice(0, 2) } });
      expect(input).not.toHaveAttribute("aria-invalid");
      expect(screen.queryByText(/must be between/)).not.toBeInTheDocument();
      expect(save).toBeDisabled();
      fireEvent.change(input, { target: { value: validMinimum } });
      expect(save).toBeEnabled();
      fireEvent.change(input, { target: { value } });
      fireEvent.click(save);
      expect(onSave).toHaveBeenCalledOnce();
      expect(onSave.mock.calls[0][0]).toBeCloseTo(metres, 6);
      // Oversized / non-finite input cannot reach the save callback.
      fireEvent.change(input, { target: { value: "100001" } });
      expect(save).toBeDisabled();
      fireEvent.change(input, { target: { value: "1e999" } });
      expect(save).toBeDisabled();
      expect(onSave).toHaveBeenCalledOnce();
    }
  );
});

it("keeps one coral-filled action on screen at a time when paused (§14x)", () => {
  h.unit = "km";
  render(
    <Entry
      elapsed={600}
      formatTime={formatClock}
      onSave={vi.fn()}
      onDiscard={vi.fn()}
      isPaused
      onPause={vi.fn()}
      onResume={vi.fn()}
    />
  );

  const resume = screen.getByRole("button", { name: "Resume run" });
  const save = screen.getByRole("button", { name: "Save treadmill run" });
  const input = screen.getByRole("textbox", {
    name: "Distance from treadmill",
  });

  // Before a distance is typed, Save is disabled and Resume carries the coral fill.
  expect(save).toBeDisabled();
  expect(resume.style.background).toBe("hsl(var(--running-fill))");

  // Once a valid distance is entered, Save takes the coral fill and Resume
  // steps back to the quiet grey so two filled buttons never compete.
  fireEvent.change(input, { target: { value: "5.0" } });
  expect(save).toBeEnabled();
  expect(resume.style.background).toMatch(/^rgba\(255/);
});

it("goes by the guided run's name while one is on", () => {
  render(
    <Entry
      name="Easy half hour"
      formatTime={formatClock}
      elapsed={60}
      onSave={vi.fn()}
      onDiscard={vi.fn()}
    />
  );
  expect(screen.getByText("Easy half hour")).toBeVisible();
  expect(screen.queryByText("Treadmill run")).toBeNull();
});
