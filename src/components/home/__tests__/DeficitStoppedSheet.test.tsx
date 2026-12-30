/**
 * What Home says once after a weigh-in under a BMI of 18.5 ended a loss:
 * what changed and where help is, with nothing to choose and nothing said
 * about anyone's health.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import DeficitStoppedSheet from "../DeficitStoppedSheet";
import { formatCalories } from "@/utils/formatNutrition";

const show = (manual: boolean) => {
  const onClose = vi.fn();
  render(
    <DeficitStoppedSheet
      open
      target={manual ? 1500 : 1960}
      manual={manual}
      onClose={onClose}
    />
  );
  return onClose;
};

describe("DeficitStoppedSheet", () => {
  it("names the limit, the new target and Beat, and closes on OK", async () => {
    const onClose = show(false);
    expect(screen.getByText("Your plan is now at maintenance")).toBeTruthy();
    expect(
      screen.getByText(
        `Tropos does not set a calorie deficit below a BMI of 18.5. Your daily target is now ${formatCalories(1960)} kcal. If you typed the wrong weight, correct it and your old plan comes back.`
      )
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Support from Beat (UK)" })
        .getAttribute("href")
    ).toBe("https://www.beateatingdisorders.org.uk/");
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("says a target the person set themselves has not moved", () => {
    show(true);
    expect(
      screen.getByText(
        new RegExp(
          `The ${formatCalories(1500)} kcal target you set yourself stays until you change it in Settings`
        )
      )
    ).toBeTruthy();
    expect(screen.queryByText(/daily target is now/)).toBeNull();
  });
});
