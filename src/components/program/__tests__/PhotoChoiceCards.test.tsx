import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import PhotoChoiceCards, {
  type PhotoChoice,
} from "@/components/program/PhotoChoiceCards";

const OPTIONS: PhotoChoice<"lifting" | "running" | "both">[] = [
  { value: "lifting", label: "Lifting", fact: "Lifts only", photo: "a.webp" },
  {
    value: "running",
    label: "Running",
    fact: "Runs only",
    photo: "b.webp",
    tone: "running",
  },
  { value: "both", label: "Both", fact: "Lifts and runs", photo: "c.webp" },
];

function draw(
  value: "lifting" | "running" | "both" | null,
  onChange = vi.fn()
) {
  render(
    <PhotoChoiceCards
      ariaLabel="Training activities"
      tone="lifting"
      options={OPTIONS}
      value={value}
      onChange={onChange}
    />
  );
  return onChange;
}

describe("PhotoChoiceCards", () => {
  it("names each card by its label and describes it by its fact", () => {
    draw(null);
    const card = screen.getByRole("radio", { name: "Running" });
    expect(card).toHaveAccessibleDescription("Runs only");
    expect(card).toHaveAttribute("aria-checked", "false");
  });

  it("rings the chosen card in the group's tone", () => {
    draw("lifting");
    const card = screen.getByRole("radio", { name: "Lifting" });
    expect(card).toHaveAttribute("aria-checked", "true");
    // A ring, never an outline: a tapped card has focus, and index.css's
    // :focus:not(:focus-visible) takes any outline off it, so the chosen
    // card drew no edge on a phone.
    expect(card.className).toMatch(/(^| )ring-2( |$)/);
    expect(card.className).toMatch(/(^| )ring-lifting( |$)/);
    expect(card.className).not.toMatch(/(^| )outline/);
  });

  it("lets one card carry its own tone among the group's", () => {
    draw("running");
    expect(screen.getByRole("radio", { name: "Running" }).className).toMatch(
      /(^| )ring-running( |$)/
    );
  });

  it("says a new choice, and not the one already made", () => {
    const onChange = draw("lifting");
    fireEvent.click(screen.getByRole("radio", { name: "Lifting" }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Both" }));
    expect(onChange).toHaveBeenCalledWith("both");
  });
});

describe("the photograph shows: only the name is laid on it", () => {
  /** The band the photograph fills, and the card's name and fact. */
  function parts(name: string) {
    const card = screen.getByRole("radio", { name });
    const band = card.querySelector("img")!.parentElement!;
    const label = document.getElementById(
      card.getAttribute("aria-labelledby")!
    )!;
    const fact = document.getElementById(
      card.getAttribute("aria-describedby")!
    )!;
    return { card, band, label, fact };
  }

  it("lays the name on the photograph and the fact under it, in the muted text", () => {
    draw(null);
    const { card, band, label, fact } = parts("Running");
    expect(band).toContainElement(label);
    expect(band).not.toContainElement(fact);
    expect(card).toContainElement(fact);
    expect(label.className).toMatch(/(^| )text-stage-foreground( |$)/);
    expect(fact.className).toMatch(/(^| )text-muted-foreground( |$)/);
    expect(fact.className).not.toMatch(/stage-foreground/);
  });

  it("gives every card the same band: 1.8:1, held to 140 px on a card the row's width", () => {
    draw(null);
    const spacers = ["Lifting", "Running", "Both"].map((name) =>
      parts(name).band.querySelector('span[aria-hidden="true"]')!
    );
    for (const spacer of spacers)
      expect(spacer.className).toContain("pt-[min(55.56%,max(140px,5.5rem))]");
  });

  it("takes the whole row for an odd last card", () => {
    draw(null);
    expect(parts("Both").card.className).toMatch(/(^| )col-span-full( |$)/);
    expect(parts("Lifting").card.className).not.toMatch(/col-span-full/);
  });

  it("stands on the secondary card's surface, which draws a ring with it", () => {
    draw("lifting");
    const { card } = parts("Lifting");
    expect(card.className).toMatch(/(^| )bg-card( |$)/);
    expect(card.className).toMatch(/(^| )surface-flat( |$)/);
    // card-shadow writes box-shadow itself, and the chosen card's ring
    // would be lost under it on dark (DESIGN_GUIDE §14o).
    expect(card.className).not.toMatch(/card-shadow/);
  });

  it("holds a white name at 4.5:1 over a white photograph", () => {
    draw(null);
    // The scrim fades over the name's top padding, 1.5rem (pt-6), and is
    // at least this dark across the name below it.
    expect(parts("Running").label.className).toMatch(/(^| )pt-6( |$)/);
    const css = readFileSync("src/styles/components.css", "utf8");
    const rule = css.match(/\.photo-choice-name \{([^}]*)\}/)![1];
    const stops = [
      ...rule.matchAll(
        /rgb\(0 0 0 \/ ([\d.]+)\) (0|calc\(100% - ([\d.]+)rem\))/g
      ),
    ].map((m) => ({
      alpha: Number(m[1]),
      fromTop: m[3] ? Number(m[3]) : null,
    }));
    const acrossName = stops.filter(
      (s) => s.fromTop === null || s.fromTop >= 1.5
    );
    expect(acrossName.length).toBeGreaterThanOrEqual(2);
    const alpha = Math.min(...acrossName.map((s) => s.alpha));

    const lin = (c: number) =>
      c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    const lum = (r: number, g: number, b: number) =>
      0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    // --stage-foreground, 240 6% 96%, as the browser paints it.
    const index = readFileSync("src/index.css", "utf8");
    const [, h, sat, l] = index
      .match(/--stage-foreground:\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/)!
      .map(Number);
    const a = (sat / 100) * Math.min(l / 100, 1 - l / 100);
    const k = (n: number) => (n + h / 30) % 12;
    const ch = (n: number) =>
      Math.round(
        (l / 100 - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))) * 255
      ) / 255;
    const name = lum(ch(0), ch(8), ch(4));
    const grey = Math.round(255 * (1 - alpha)) / 255;
    const behind = lum(grey, grey, grey);
    expect((name + 0.05) / (behind + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});
