import { describe, expect, it, vi } from "vitest";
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
