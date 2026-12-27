import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import WaterCard from "../WaterCard";
import WeightTile from "../WeightTile";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/homeAnalytics", () => ({ track: vi.fn() }));

/**
 * Water and Weight are PEER compact tiles: the same row on Home, the
 * same rank, one in each half of the pyramid's right column. They are
 * rendered by two different components, so nothing local to either one
 * could notice that they had drifted a full typographic tier apart —
 * water at `text-xl` / 700 with a `text-xs` unit, weight at `text-2xl`
 * / 800 with a `text-sm` unit.
 *
 * Visible in the Home capture as the water figure reading smaller and
 * lighter than the weight figure beside it, and a direct breach of
 * DESIGN_GUIDE's weight rule: "Never mix 700 and 800 in the same visual
 * tier."
 *
 * A per-file scan cannot catch this class — within each component the
 * treatment was self-consistent. Only a test that renders the PAIR can.
 */
function numeralOf(root: HTMLElement, text: RegExp): HTMLElement {
  const el = Array.from(root.querySelectorAll("p")).find(
    (p) => text.test(p.textContent ?? "") && p.className.includes("font-figure")
  );
  if (!el) throw new Error(`no numeral matching ${text} in ${root.innerHTML}`);
  return el as HTMLElement;
}

describe("Home compact tiles share one numeral tier", () => {
  it("the water figure is rendered at the same size and weight as the weight figure", () => {
    const { container: water } = render(
      <WaterCard compact ml={0} targetMl={2000} onLog={vi.fn()} />
    );
    const { container: weight } = render(
      <WeightTile
        lastWeight="70.0"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="From profile"
      />
    );

    const waterNum = numeralOf(water, /0/);
    const weightNum = numeralOf(weight, /70\.0/);

    for (const cls of [
      "text-2xl",
      "font-extrabold",
      "font-figure",
      "tabular-nums",
    ]) {
      expect(waterNum, `water numeral missing ${cls}`).toHaveClass(cls);
      expect(weightNum, `weight numeral missing ${cls}`).toHaveClass(cls);
    }
    // The pair, stated as the invariant rather than as two coincidences.
    expect(waterNum.className.match(/text-\dxl/)?.[0]).toBe(
      weightNum.className.match(/text-\dxl/)?.[0]
    );
  });

  it("the water unit is set as the weight unit is: the text face, small, medium", () => {
    /* "0 ml" and "81.7 kg" sit side by side. The water unit inherited
       the figure's face (Archivo) at a regular weight while "kg" was the
       text face at medium, so the two units in one row did not match.
       Each unit is a word in the text face (`font-sans`), text-sm,
       font-medium. */
    const { container: water } = render(
      <WaterCard compact ml={0} targetMl={2000} onLog={vi.fn()} />
    );
    const { getByText: inWeight } = render(
      <WeightTile
        lastWeight="70.0"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="From profile"
      />
    );
    const waterUnit = numeralOf(water, /0/).querySelector("span");
    expect(waterUnit).toHaveTextContent(/^ml$/);
    expect(waterUnit).toHaveClass("font-sans", "text-sm", "font-medium");
    expect(inWeight("kg")).toHaveClass("text-sm", "font-medium");
    // "kg" is outside the figure, so it is the text face already.
    expect(inWeight("kg").closest(".font-figure")).toBeNull();
  });

  it("both tiles name themselves in the same register", () => {
    /* Water once rendered "Water" in sentence case beside "WEIGHT" in
       the then-canonical uppercase, because it hand-rolled `text-xs
       font-medium` instead of using `SectionLabel` — one of the last
       survivors of the ~60 variants that primitive consolidated. Same
       peer-tile mismatch as the numeral tier, one line further up the
       card. Both are the names of cards, so both read as one (§14bd). */
    const { container: water } = render(
      <WaterCard compact ml={0} targetMl={2000} onLog={vi.fn()} />
    );
    const { container: weight } = render(
      <WeightTile
        lastWeight="70.0"
        weightUnit="kg"
        onLogWeight={vi.fn()}
        lastWeightDate="From profile"
      />
    );

    const labelOf = (root: HTMLElement, text: string) => {
      const el = Array.from(root.querySelectorAll("p")).find(
        (p) => p.textContent?.trim() === text
      );
      if (!el) throw new Error(`no "${text}" label in ${root.innerHTML}`);
      return el;
    };

    for (const [root, text] of [
      [water, "Water"],
      [weight, "Weight"],
    ] as const) {
      const label = labelOf(root, text);
      expect(label, `"${text}" is not the canonical label`).toHaveClass(
        "text-sm",
        "font-semibold",
        "text-foreground"
      );
      expect(label).not.toHaveClass("uppercase");
    }
  });

  it("both tiles keep their unit secondary to the figure", () => {
    /* The unit used to be the TARGET ("/ 2 L"); the card now shows the
       amount's own unit instead, so this looks for the unit rather than
       the denominator. 4.5 L, not 0 ml, because the point is that the
       unit span is secondary whatever it says. */
    const { container: water } = render(
      <WaterCard compact ml={4500} targetMl={2000} onLog={vi.fn()} />
    );
    const unit = Array.from(water.querySelectorAll("span")).find(
      (s) => (s.textContent ?? "").trim() === "L"
    );
    expect(unit).toBeDefined();
    expect(unit).toHaveClass("text-sm");
    expect(unit).not.toHaveClass("text-2xl");
  });

  it("water's one control is in its label row, named by what it adds", () => {
    /* The other half of the peer contract, one axis over from the
       numeral tier. Water's third row held two controls through four
       passes and read wrong from a device every time, because two 44px
       targets cannot share a 151px row with anything. Owner's calls: one
       control, no minus (then), and it says its amount rather than a line
       under the figure saying it (26 December 2026, §14bd). */
    const { container: water } = render(
      <WaterCard
        compact
        ml={500}
        targetMl={2000}
        servingMl={250}
        onLog={vi.fn()}
      />
    );
    const add = water.querySelector(
      'button[aria-label^="Add 250"]'
    ) as HTMLElement;
    expect(add).toHaveTextContent("250 ml");
    expect(water.querySelector('button[aria-label^="Remove"]')).toBeNull();
    expect(water.textContent).not.toContain("Tap +");
    // At larger text it moves to the tile's empty foot.
    expect(add).toHaveClass("absolute", "top-2", "@max-[7.8em]:bottom-3");
  });
});
