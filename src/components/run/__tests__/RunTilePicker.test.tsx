/**
 * RunTilePicker contract (run fast-launch arc). Pins the freeform one-tap
 * surface: the four direct-launch tiles (Easy/Tempo/Long/Free), a tile tap
 * emitting its activityType, and "More options" → the full modal.
 * See spec `spec-run-fast-launch.md` §10.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import RunTilePicker from "../RunTilePicker";

/* These components read the display unit, which resolves from the auth
   profile — and `useAuth` throws outside an AuthProvider, which none of
   these render inside. Mocking the one-export hook rather than `@/lib/auth`
   keeps the blast radius at one symbol: a bare factory mock of `auth` would
   leave its other exports undefined and fail at some unrelated call site.
   Metric is the app default, so the existing assertions are unaffected. */
vi.mock("@/hooks/useDistanceUnit", () => ({
  useDistanceUnit: () => "km" as const,
}));

vi.mock("../ShoeSelector", () => ({
  default: () => <div data-testid="shoe" />,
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
  it("renders the four direct-launch tiles", () => {
    setup();
    ["Easy run", "Tempo run", "Long run", "Free run"].forEach((name) =>
      expect(screen.getByText(name)).toBeInTheDocument()
    );
  });

  it("tapping a tile calls onPickType with its activityType", () => {
    const { onPickType } = setup();
    fireEvent.click(screen.getByText("Tempo run"));
    expect(onPickType).toHaveBeenCalledWith("tempo");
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

  it("starts the tiles at the top, under the heading, not centred", () => {
    setup();
    const column = screen.getByText("Tempo run").closest("div.flex-col.gap-3");
    expect(column).not.toBeNull();
    expect(column).not.toHaveClass("justify-center");
  });

  it("draws tiles on the card surface with unboxed coral icons rather than pink washes", () => {
    setup({ repeatType: "easy" });
    const tile = screen.getByText("Tempo run").closest("button")!;
    expect(tile).toHaveClass("bg-card", "surface-flat");
    expect(tile.className).not.toContain("bg-running/");
    const repeat = screen.getByText("Repeat easy run").closest("button")!;
    expect(repeat).toHaveClass("bg-card", "surface-flat");
    expect(repeat.className).not.toContain("bg-running/");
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

  it("says it is hot under the tiles, with MET Norway's credit, and offers nothing to adjust", () => {
    setup({ heat: { level: "hot", line: HOT_LINE } });
    const note = screen.getByRole("note", { name: "Hot day" });
    expect(note).toHaveTextContent(HOT_LINE);
    expect(note).toHaveTextContent("Weather data from MET Norway");
    // A free run has no planned targets to adjust and no session to swap.
    expect(note.querySelector("button")).toBeNull();
    // Under the tiles, so the note arriving never moves them.
    const tile = screen.getByText("Free run");
    expect(
      tile.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("says nothing of heat on a mild day", () => {
    setup();
    expect(screen.queryByRole("note", { name: "Hot day" })).toBeNull();
  });
});
