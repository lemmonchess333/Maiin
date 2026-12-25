/**
 * RunTilePicker contract (map-backed launch cockpit). Pins the freeform
 * launch surface: segmented selection of Easy/Tempo/Long/Free, Outdoor vs
 * Treadmill toggle, primary coral Start CTA emitting the chosen type (+ place),
 * repeatType pre-selection, "More options" → full modal, and hot-day HeatPanel.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import RunTilePicker from "../RunTilePicker";

vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));

vi.mock("../ShoeSelector", () => ({
  default: () => <div data-testid="shoe" />,
}));

vi.mock("../RunMapLazy", () => ({
  default: () => <div data-testid="mock-run-map" />,
}));

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

afterEach(() => cleanup());

function setup(
  overrides: Partial<React.ComponentProps<typeof RunTilePicker>> = {}
) {
  const onPickType = vi.fn();
  const onMoreOptions = vi.fn();
  const onBack = vi.fn();
  const onSelectShoe = vi.fn();
  render(
    <RunTilePicker
      paceTable={null}
      selectedShoeId={null}
      onSelectShoe={onSelectShoe}
      onPickType={onPickType}
      onMoreOptions={onMoreOptions}
      onBack={onBack}
      {...overrides}
    />
  );
  return { onPickType, onMoreOptions, onBack };
}

describe("RunTilePicker", () => {
  it("renders the four direct-launch types as radio options and a primary Start run button", () => {
    setup();
    ["Easy", "Tempo", "Long", "Free"].forEach((label) =>
      expect(screen.getByRole("radio", { name: label })).toBeInTheDocument()
    );
    const startBtn = screen.getByRole("button", { name: "Start run" });
    expect(startBtn).toBeInTheDocument();
    expect(startBtn).toHaveAttribute("data-guide-anchor", "first-run");
    expect(screen.getByTestId("mock-run-map")).toBeInTheDocument();
  });

  it("selecting a run type and tapping Start run calls onPickType with that activityType", () => {
    const { onPickType } = setup();
    fireEvent.click(screen.getByRole("radio", { name: "Tempo" }));
    expect(onPickType).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    expect(onPickType).toHaveBeenCalledWith("tempo");
  });

  it("pre-selects repeatType without auto-starting and shows a quiet habit caption", () => {
    const { onPickType } = setup({ repeatType: "long" });
    expect(screen.getByRole("radio", { name: "Long" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    expect(screen.getByText("Usually long run")).toBeInTheDocument();
    expect(onPickType).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    expect(onPickType).toHaveBeenCalledWith("long");
  });

  it("switches to Treadmill mode, hides the map, updates the CTA, and emits treadmill place", () => {
    const { onPickType } = setup();
    fireEvent.click(screen.getByRole("radio", { name: "Treadmill" }));
    expect(screen.queryByTestId("mock-run-map")).toBeNull();
    expect(screen.getByText("Indoor treadmill")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Start on the treadmill" })
    );
    expect(onPickType).toHaveBeenCalledWith("easy", "treadmill");
  });

  it("uses DS SegmentedControl radio pills without bg-running washes", () => {
    setup();
    const tempo = screen.getByRole("radio", { name: "Tempo" });
    expect(tempo.className).not.toContain("bg-running/");
  });

  it("More options calls onMoreOptions (→ full modal)", () => {
    const { onMoreOptions } = setup();
    fireEvent.click(screen.getByRole("button", { name: /More options/i }));
    expect(onMoreOptions).toHaveBeenCalledTimes(1);
  });

  it("Back calls onBack", () => {
    const { onBack } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Back/i }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

it("offers repeatable run help without starting or changing setup", () => {
  const onHelp = vi.fn();
  const { onPickType, onMoreOptions, onBack } = setup({ onHelp });
  fireEvent.click(screen.getByRole("button", { name: "How runs work" }));
  fireEvent.click(screen.getByRole("button", { name: "How runs work" }));
  expect(onHelp).toHaveBeenCalledTimes(2);
  expect(onPickType).not.toHaveBeenCalled();
  expect(onMoreOptions).not.toHaveBeenCalled();
  expect(onBack).not.toHaveBeenCalled();
});

describe("RunTilePicker on a hot day (heatAdjustment.ts)", () => {
  const HOT_LINE =
    "By a common rule of thumb, this heat slows the same effort by 2–3%.";

  it("says it is hot outdoors under the type picker, with MET Norway's credit, and hides heat on treadmill", () => {
    setup({ heat: { level: "hot", line: HOT_LINE } });
    const note = screen.getByRole("note", { name: "Hot day" });
    expect(note).toHaveTextContent(HOT_LINE);
    expect(note).toHaveTextContent("Weather data from MET Norway");
    // A free run has no planned targets to adjust and no session to swap.
    expect(note.querySelector("button")).toBeNull();
    // Under the run-type selector, so the note arriving never moves it.
    const picker = screen.getByRole("radiogroup", { name: "Run type" });
    expect(
      picker.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Treadmill" }));
    expect(screen.queryByRole("note", { name: "Hot day" })).toBeNull();
  });

  it("says nothing of heat on a mild day", () => {
    setup();
    expect(screen.queryByRole("note", { name: "Hot day" })).toBeNull();
  });
});
