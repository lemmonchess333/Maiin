import { describe, it, expect } from "vitest";
import { parseFoodText } from "@/lib/nlFoodParser";
import { typedMealLogged, typedMealQuestion } from "@/lib/typedMealCheck";

describe("typedMealQuestion", () => {
  it("is none for a meal that was read whole", () => {
    expect(typedMealQuestion(parseFoodText("2 eggs, toast"))).toBeNull();
    expect(typedMealQuestion([])).toBeNull();
  });

  it("names what each guess was read as, and leaves the sure ones out", () => {
    expect(
      typedMealQuestion(parseFoodText("2 eggs, 3 rice, battered sausage"))
        ?.description
    ).toBe(
      "“Rice (x3)” was read as 474g of rice, 600 kcal. “Battered sausage” was read as 56g of sausage, 170 kcal. “battered” wasn’t recognised."
    );
  });

  it("lists more than one word it did not know", () => {
    const [row] = parseFoodText("6 chicken bites");
    const ask = (unread: string[]) =>
      typedMealQuestion([
        { ...row, check: { readAs: "900g of chicken", unread } },
      ])?.description;
    expect(ask(["zesty", "bites"])).toMatch(
      /“zesty” and “bites” weren’t recognised\.$/
    );
    expect(ask(["very", "zesty", "bites"])).toMatch(
      /“very”, “zesty” and “bites” weren’t recognised\.$/
    );
  });
});

describe("typedMealLogged", () => {
  const said = (text: string) =>
    typedMealLogged(parseFoodText(text), text.split(",").length);

  it("names one food, with its calories", () => {
    expect(said("6 chicken nuggets")).toBe(
      "Logged Chicken nuggets (x6), 261 kcal"
    );
  });

  it("counts several, with what they come to", () => {
    expect(said("2 eggs, toast")).toBe("2 items logged, 236 kcal");
  });

  it("says when two of the same were added up", () => {
    expect(said("egg, egg")).toBe("1 item logged (1 combined), 156 kcal");
  });
});
