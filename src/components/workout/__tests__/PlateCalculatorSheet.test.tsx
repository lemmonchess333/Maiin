import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { lbToKg } from "@/lib/weightUnits";

const unitMock = vi.hoisted(() => ({ current: "kg" as "kg" | "lbs" }));
vi.mock("@/hooks/useLiftUnit", () => ({
  useLiftUnit: () => unitMock.current,
}));

vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));
const haptic = vi.hoisted(() => vi.fn());
vi.mock("@/lib/haptic", () => ({ haptic }));

import PlateCalculatorSheet from "../PlateCalculatorSheet";

afterEach(() => {
  cleanup();
  haptic.mockClear();
  unitMock.current = "kg";
});

type Props = Partial<Parameters<typeof PlateCalculatorSheet>[0]>;
const show = (props: Props = {}) =>
  render(
    <PlateCalculatorSheet
      open
      onClose={() => {}}
      weightKg={60}
      onApplyWeight={() => {}}
      {...props}
    />
  );
/** The figure the sheet leads with, and the line that says how far off. */
const total = () =>
  document.querySelector(".bar-total")!.textContent!.replace(/\s+/g, " ");
const said = (words: string) =>
  screen.getByText(
    (_, el) =>
      el?.tagName === "P" && el.textContent?.replace(/\u00a0/g, " ") === words
  );
/** One side's plates, as the chips say them. */
const loaded = () => {
  const chips = screen.queryByRole("group", { name: "Loaded plates per side" });
  return chips
    ? within(chips)
        .getAllByRole("button")
        .map((chip) => chip.textContent)
    : [];
};
/** The same, from the drawing: one end's plates, out from the collar. */
const drawn = () =>
  [
    ...document
      .querySelector("[data-barbell-end]")!
      .querySelectorAll<SVGElement>("[data-plate]"),
  ].map((plate) => plate.dataset.plate);
const add = (plate: string) =>
  fireEvent.click(
    screen.getByRole("button", { name: `Add ${plate} plate per side` })
  );
const remove = (plate: string) =>
  fireEvent.click(
    screen.getByRole("button", { name: `Remove one ${plate} plate per side` })
  );

describe("Load the bar", () => {
  it("leads with the load, and Done where the set already has it", () => {
    const onApplyWeight = vi.fn();
    const onClose = vi.fn();
    show({ onApplyWeight, onClose });
    expect(
      screen.getByRole("dialog", { name: "Load the bar" })
    ).toBeInTheDocument();
    expect(total()).toBe("60 kg");
    expect(said("On the bar")).toBeInTheDocument();
    expect(said("Exactly your target")).toBeInTheDocument();
    expect(loaded()).toEqual(["20"]);
    expect(drawn()).toEqual(["20"]);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onApplyWeight).not.toHaveBeenCalled();
  });

  it.each([
    // 1.25 kg a side is the smallest step; a tie goes to the lighter load.
    [61, 60, "1 kg less than your 61 kg target"],
    [62, 62.5, "0.5 kg more than your 62 kg target"],
  ])(
    "offers the closest load to %s kg, and says how far off it is",
    (weightKg, closest, words) => {
      const onApplyWeight = vi.fn();
      const onClose = vi.fn();
      show({ weightKg, onApplyWeight, onClose });
      expect(said("Closest you can load")).toBeInTheDocument();
      expect(total()).toBe(`${closest} kg`);
      expect(said(words)).toBeInTheDocument();
      fireEvent.click(
        screen.getByRole("button", { name: `Use ${closest} kg` })
      );
      expect(onApplyWeight).toHaveBeenCalledWith(closest);
      expect(onClose).toHaveBeenCalledOnce();
    }
  );

  it("loads small plates exactly, and has them on the rack", () => {
    show({ weightKg: 61.25, smallPlates: true });
    expect(loaded()).toEqual(["20", "0.625"]);
    expect(said("Exactly your target")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add 0.625 kg plate per side" })
    ).toBeInTheDocument();
  });

  it("switches between the 20 kg and 15 kg bar", () => {
    show({ weightKg: 55 });
    expect(loaded()).toEqual(["15", "2.5"]);
    fireEvent.click(screen.getByRole("radio", { name: "15 kg bar" }));
    expect(loaded()).toEqual(["20"]);
    expect(total()).toBe("55 kg");
  });

  it("works in pounds, on a 45 or 35 lb bar", () => {
    unitMock.current = "lbs";
    show({ weightKg: lbToKg(137.5), smallPlates: true });
    expect(total()).toBe("137.5 lb");
    expect(loaded()).toEqual(["45", "1.25"]);
    fireEvent.click(screen.getByRole("radio", { name: "35 lb bar" }));
    expect(loaded()).toEqual(["45", "5", "1.25"]);
  });

  it("takes plates on and off both ends, and uses what is built", async () => {
    const onApplyWeight = vi.fn();
    const onClose = vi.fn();
    show({ onApplyWeight, onClose });
    add("10 kg");
    expect(total()).toBe("80 kg");
    expect(loaded()).toEqual(["20", "10"]);
    expect(drawn()).toEqual(["20", "10"]);
    expect(said("20 kg more than your 60 kg target")).toBeInTheDocument();
    add("10 kg");
    expect(loaded()).toEqual(["20", "2 × 10"]);
    remove("10 kg");
    remove("20 kg");
    expect(total()).toBe("40 kg");
    // One taken off slides out before it goes.
    await waitFor(() => expect(drawn()).toEqual(["10"]));
    fireEvent.click(screen.getByRole("button", { name: "Use 40 kg" }));
    expect(onApplyWeight).toHaveBeenCalledWith(40);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("taps lightly for a plate, and harder as it reaches the set's weight", () => {
    show();
    add("5 kg");
    remove("5 kg");
    expect(haptic.mock.calls.map(([kind]) => kind)).toEqual([
      "light",
      "medium",
    ]);
  });

  it("clears the bar, and resets to the set's own weight", () => {
    show({ weightKg: 100 });
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear bar" }));
    expect(total()).toBe("20 kg");
    expect(said("Just the bar")).toBeInTheDocument();
    expect(said("No plates yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear bar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(total()).toBe("100 kg");
    expect(loaded()).toEqual(["25", "15"]);
  });

  it("says so below the bar, and uses nothing until a plate is on it", () => {
    show({ weightKg: 12 });
    expect(said("Below the bar")).toBeInTheDocument();
    expect(total()).toBe("12 kg");
    expect(
      said(
        "The bar alone is 20 kg. Try dumbbells, a lighter bar, or add plates."
      )
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
    add("5 kg");
    expect(screen.getByRole("button", { name: "Use 30 kg" })).toBeEnabled();
  });

  it("starts a set with no weight from the bar, with no target to miss", () => {
    show({ weightKg: 0 });
    expect(said("Just the bar")).toBeInTheDocument();
    expect(said("Add plates to build your weight")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use 20 kg" })).toBeEnabled();
  });

  it("has no Use where there is no set to put it in", () => {
    show({ weightKg: 62, onApplyWeight: undefined });
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Use/ })).toBeNull();
  });
});

describe("Load the bar — since the last set", () => {
  const eighty = {
    weightKg: 80,
    unit: "kg" as const,
    bar: 20,
    perSide: [
      { plate: 25, count: 1 },
      { plate: 5, count: 1 },
    ],
  };

  it("says which plates to add where it knows what was on the bar", () => {
    show({ weightKg: 85, lastBar: eighty });
    expect(said("Add 2.5 kg each side")).toBeInTheDocument();
    expect(said("Since your last set, 80 kg")).toBeInTheDocument();
    // It follows what is built.
    add("10 kg");
    expect(said("Add 10 and 2.5 kg each side")).toBeInTheDocument();
  });

  it("says nothing where it does not know, or the bar is another one", () => {
    show({ weightKg: 85 });
    expect(screen.queryByText(/Since your last set/)).toBeNull();
    cleanup();
    show({ weightKg: 85, lastBar: eighty });
    fireEvent.click(screen.getByRole("radio", { name: "15 kg bar" }));
    expect(screen.queryByText(/Since your last set/)).toBeNull();
    cleanup();
    unitMock.current = "lbs";
    show({ weightKg: 85, lastBar: eighty });
    expect(screen.queryByText(/Since your last set/)).toBeNull();
  });

  it("opens on the bar the last set used", () => {
    show({ weightKg: 75, lastBar: { ...eighty, weightKg: 75, bar: 15 } });
    expect(screen.getByRole("radio", { name: "15 kg bar" })).toBeChecked();
    expect(said("Same plates")).toBeInTheDocument();
  });

  it("hands on the bar as it was left, by Done or by Use, never by the X", () => {
    const onLoaded = vi.fn();
    show({ weightKg: 80, onLoaded });
    fireEvent.click(screen.getByRole("button", { name: "Close sheet" }));
    expect(onLoaded).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onLoaded).toHaveBeenLastCalledWith(eighty);
    add("2.5 kg");
    fireEvent.click(screen.getByRole("button", { name: "Use 85 kg" }));
    expect(onLoaded).toHaveBeenLastCalledWith({
      ...eighty,
      weightKg: 85,
      perSide: [...eighty.perSide, { plate: 2.5, count: 1 }],
    });
  });
});

/* One ramp on one screen (Lift4 (5)): the sheet plates up the warm-up
   sets the session lists, and works out none of its own. It used to:
   for 100 kg × 8 the session listed bar × 10, 50 × 5 and 70 × 3 while
   the sheet on top of it listed bar × 8, 50 × 5, 70 × 3 and 85 × 1. */
describe("Load the bar — the session's warm-up sets", () => {
  const RAMP = [
    { weight: 20, reps: 10 },
    { weight: 50, reps: 5 },
    { weight: 70, reps: 3 },
  ];
  const toggle = () => screen.getByRole("button", { name: /^Warm-up sets/ });
  const rows = () =>
    screen
      .getAllByRole("listitem")
      .map((row) => row.textContent?.replace(/\u00a0/g, " "));

  it("plates up the session's own sets and adds none", () => {
    show({ weightKg: 100, warmups: RAMP });
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(toggle()).toHaveTextContent("3 sets");
    expect(screen.queryByText("Bar only")).not.toBeInTheDocument();

    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(rows()).toEqual([
      "20 kg × 10Bar only",
      "50 kg × 515 each side",
      "70 kg × 325 each side",
    ]);

    // The bar changes the plates, never the session's weights.
    fireEvent.click(screen.getByRole("radio", { name: "15 kg bar" }));
    expect(rows()).toEqual([
      "20 kg × 102.5 each side",
      "50 kg × 5152.5 each side",
      "70 kg × 3252.5 each side",
    ]);
  });

  it("has no list for an exercise the session gives no warm-up", () => {
    show({ weightKg: 100 });
    expect(screen.queryByRole("button", { name: /Warm-up/ })).toBeNull();
  });

  it("plates up a pound kit's warm-ups in pounds", () => {
    unitMock.current = "lbs";
    show({
      weightKg: lbToKg(225),
      warmups: [
        { weight: lbToKg(45), reps: 10 },
        { weight: lbToKg(115), reps: 5 },
      ],
    });
    fireEvent.click(toggle());
    expect(rows()).toEqual(["45 lb × 10Bar only", "115 lb × 535 each side"]);
  });
});
