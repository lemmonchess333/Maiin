import { describe, it, expect } from "vitest";
import {
  applyFoodSuggestionToInput,
  foodSearchWords,
  getFoodSuggestions,
  parseFoodText,
  withoutNumberCommas,
  type ParsedFood,
} from "@/lib/nlFoodParser";

/* What a person types on an ordinary British day. Before these foods and
   measures had rows, the reader took the nearest food it knew and logged it
   without a word: "6 chicken nuggets" came to 1,488 kcal, "10 chips" to
   3,650, "a dozen eggs" to 78 and "bottle of wine" to 125. The totals feed
   the adaptive target, so each phrase carries the range a dietitian's
   tables or the pack would put it in, wide enough for brands to differ. */

const total = (rows: ParsedFood[]) =>
  rows.reduce((sum, row) => sum + row.calories, 0);

const READ_WITHOUT_ASKING: readonly [string, number, number][] = [
  // The ten that were measured wrong.
  ["6 chicken nuggets", 220, 320],
  ["4 fish fingers", 200, 290],
  ["10 chips", 150, 330],
  ["a dozen eggs", 850, 1050],
  ["bottle of wine", 550, 700],
  ["coke zero", 0, 5],
  ["caesar salad", 200, 420],
  ["10 raspberries", 10, 35],
  ["100g dry rice", 340, 370],
  ["spag bol", 400, 700],

  // Counted pieces.
  ["half a dozen eggs", 420, 530],
  ["eggs x2", 140, 180],
  ["2x eggs", 140, 180],
  ["a couple of crumpets", 180, 240],
  ["2 fish cakes", 300, 420],
  ["3 chicken goujons", 200, 320],
  ["2 hash browns", 130, 220],
  ["3 roast potatoes", 200, 380],
  ["2 yorkshire puddings", 90, 180],
  ["5 dried apricots", 50, 100],
  ["10 crisps", 80, 130],
  ["20 peanuts", 90, 140],
  ["2 salmon fillets", 450, 650],
  ["4 sausages and mash", 750, 1100],
  ["2 eggs 2 toast", 270, 360],
  ["3 eggs 1 toast", 270, 360],
  ["5 celebrations", 170, 250],
  ["2 chicken fajitas", 400, 700],
  ["6 sushi", 180, 350],

  // Measures and containers.
  ["2 slices of ham", 50, 90],
  ["a slice of cheese", 80, 125],
  ["3 rashers of bacon", 170, 260],
  ["handful of nuts", 150, 210],
  ["knob of butter", 60, 90],
  ["4 squares of chocolate", 120, 180],
  ["tin of tuna", 100, 180],
  ["tin of baked beans", 290, 360],
  ["half a tin of beans", 145, 180],
  ["2 bags of crisps", 260, 320],
  ["bottle of beer", 120, 170],
  ["a pint of cider", 200, 280],
  ["pint of guinness", 190, 230],
  ["large glass of red wine", 180, 230],
  ["shot of vodka", 50, 65],
  ["a kilo of chicken", 1450, 1800],
  ["6 pack of beer", 780, 1000],
  ["6 pack of crisps", 700, 1000],
  ["tin of beer", 120, 170],
  ["half a tub of hummus", 140, 320],
  ["chicken breast (200g)", 300, 360],

  // Breakfast.
  ["2 weetabix with milk", 200, 300],
  ["a bowl of cornflakes with semi skimmed milk", 180, 280],
  ["full english", 700, 1200],
  ["bacon roll", 280, 450],
  ["bacon sandwich", 320, 480],
  ["i had 2 eggs for breakfast", 140, 180],
  ["shreddies with milk", 220, 330],
  ["sausage and egg mcmuffin", 380, 470],

  // Lunch.
  ["sausage roll", 300, 450],
  ["cornish pasty", 420, 650],
  ["ham and cheese sandwich", 350, 520],
  ["tuna mayo sandwich", 320, 480],
  ["beans on toast", 220, 400],
  ["jacket potato with beans", 330, 520],
  ["tomato soup", 120, 210],
  ["scotch egg", 230, 330],
  ["chicken caesar salad", 250, 550],
  ["cheese and chutney sandwich", 330, 520],
  ["ham and mustard sandwich", 270, 420],
  ["packet of quavers", 80, 115],

  ["mcmuffin", 290, 440],
  // Dinner.
  ["fish and chips", 750, 1100],
  ["sunday roast", 550, 950],
  ["shepherd’s pie", 320, 520],
  ["chicken tikka masala", 380, 650],
  ["chicken korma with pilau rice", 550, 900],
  ["chow mein", 400, 700],
  ["6 chicken nuggets with chips", 500, 750],
  ["a pizza", 750, 1200],
  // Named by its kind or its size it is a whole one, as a counted one is.
  ["margherita pizza", 750, 1200],
  ["large pepperoni pizza", 750, 1300],
  ["frozen pizza", 750, 1200],
  ["12 inch pizza", 750, 1200],
  ["half a 12 inch pizza", 375, 600],
  ["four cheese pizza", 750, 1200],
  ["2 slices of pepperoni pizza", 500, 700],
  ["a slice of margherita", 220, 340],
  ["chicken katsu curry", 550, 900],
  ["chips and curry sauce", 350, 550],
  ["3 poppadoms and mango chutney", 150, 290],
  ["fried plantain", 220, 380],
  ["ham and pineapple pizza", 750, 1200],
  ["jacket potato cheese and beans", 420, 600],

  // A count of pieces, where the row is a portion of them.
  ["4 ribs", 350, 600],
  ["8 ravioli", 150, 260],
  ["10 tortellini", 70, 160],
  ["4 duck pancakes", 380, 600],
  ["10 sweet potato fries", 50, 110],
  ["3 prawn toasts", 170, 290],
  ["6 baby corn", 15, 35],
  ["10 hula hoops", 30, 60],
  ["10 wotsits", 40, 80],
  // Slices of cooked meat, which used to be three pasties.
  ["3 chicken slices", 50, 120],
  ["3 turkey slices", 50, 120],
  ["ham and chicken slices", 120, 280],
  ["chicken bake", 350, 460],

  // One topping goes over a plate of crackers.
  ["4 crackers with cheese", 130, 260],
  ["10 crackers with cheese", 200, 330],
  ["4 crackers with hummus", 170, 300],
  ["3 rice cakes with peanut butter", 240, 340],

  // An amount typed beside a food belongs to one of them.
  ["2 slices toast 10g butter", 210, 260],
  ["toast 10g butter", 130, 180],
  ["200g chicken 150g rice", 480, 580],
  ["chicken 200g rice 150g", 480, 580],
  ["a 200g steak", 480, 620],
  ["2 x 30g cheese", 220, 260],
  ["1,500g potatoes", 1000, 1500],
  ["2 eggs,100g ham", 260, 340],
  ["1,5 bananas", 130, 180],
  ["100ml double cream", 440, 520],
  ["100g double cream", 440, 520],
  ["200ml tomato soup", 80, 130],

  // Weighed before it is cooked.
  ["75g uncooked pasta", 240, 280],
  ["100g raw chicken breast", 95, 125],

  // Snacks, puddings and drinks.
  ["2 digestives", 130, 160],
  ["a mars bar", 210, 240],
  ["apple crumble and custard", 380, 560],
  ["2 satsumas", 40, 75],
  ["a kiwi fruit", 30, 60],
  ["scone with jam", 260, 360],
  ["freddo", 85, 105],
  ["piece of fruit", 40, 110],
  ["muller corner", 125, 200],
  ["mint choc chip ice cream", 170, 260],
  ["lemon drizzle cake", 230, 400],
  ["gin and tonic", 75, 130],
  ["double vodka and diet coke", 95, 125],
  ["vodka and coke with ice", 160, 210],
  ["lucozade zero", 0, 10],
  ["margarita", 150, 260],
  ["vodka lime and soda", 50, 80],
  ["americano with milk", 15, 45],
  ["coffee 2 sugars", 30, 45],
  ["sugar free lemonade", 0, 5],
  ["tea no sugar", 0, 10],
  ["pint of water", 0, 0],
];

describe("everyday phrases log a believable number", () => {
  it("covers at least sixty of them", () => {
    expect(READ_WITHOUT_ASKING.length).toBeGreaterThanOrEqual(60);
  });

  it.each(READ_WITHOUT_ASKING)(
    "%s is between %i and %i kcal",
    (text, least, most) => {
      const rows = parseFoodText(text);
      for (const row of rows) {
        expect(row.unrecognized, row.name).toBeUndefined();
        expect(row.quantityIssue, row.name).toBeUndefined();
        expect(row.check, row.name).toBeUndefined();
      }
      expect(total(rows)).toBeGreaterThanOrEqual(least);
      expect(total(rows)).toBeLessThanOrEqual(most);
    }
  );
});

describe("a guess says so", () => {
  /* The rows are still there, so the page can show what each was read as
     with its calories; none of them may be saved without an answer. */
  it.each([
    // Words nothing was made of.
    ["6 chicken bites", "900g of chicken", ["bites"]],
    ["fried mushrooms", "70g of mushrooms", ["fried"]],
    ["battered sausage", "56g of sausage", ["battered"]],
    ["skinny latte", "470ml of latte", ["skinny"]],
    ["reduced fat hummus", "100g of hummus", ["reduced fat"]],
    ["hoisin duck wrap", "wrap, 1 wrap", ["hoisin"]],
    ["halloumi fries", "117g of fries", ["halloumi"]],
    ["burger without bun", "burger, 1 burger", ["without bun"]],
    // A count of a food nothing says the weight of one of.
    ["6 chicken", "900g of chicken", []],
    ["3 rice", "474g of rice", []],
    // A measure with no weight for that food.
    ["2 pieces of chicken", "300g of chicken", ["piece"]],
    ["punnet of strawberries", "152g of strawberries", ["punnet"]],
    // So few of what comes by the bag are not two of them.
    ["2 crisps", "4g of crisps", []],
    ["2 wotsits", "2g of wotsits", []],
    ["2 ravioli", "24g of ravioli", []],
    // Four of a food are not four portions, bowls or plates of it.
    ["3 plantain", "360g of plantain", []],
    ["2 moussaka", "660g of moussaka", []],
    ["3 nachos", "3 × nachos, 1 serving", []],
    ["3 pieces of lasagne", "900g of lasagne", ["piece"]],
    // A slice or a whole one.
    ["pizza", "pizza, 1 slice", []],
    ["leftover pizza", "pizza, 1 slice", []],
    // Cooked chicken by the slice, or the bakery's pasty.
    ["a chicken slice", "140g of chicken bake", []],
    ["a steak slice", "140g of steak bake", []],
    // An amount that could be of either food, or was scaled by neither.
    ["porridge 40g oats", "40g of oats", ["40g"]],
    ["chicken 200g rice", "rice with chicken, 158g cooked", ["200g"]],
    // One portion of chicken is not a bird.
    ["a whole roast chicken", "150g of chicken", ["whole"]],
    // A bar or a stick is a cut of a food only where it comes that way.
    ["strawberry bar", "12g of strawberry", ["bar"]],
    ["halloumi sticks", "60g of halloumi", ["sticks"]],
  ])("%s was read as %s", (text, readAs, unread) => {
    const rows = parseFoodText(text);
    expect(rows).toHaveLength(1);
    expect(rows[0].check).toEqual({ readAs, unread });
    expect(rows[0].calories).toBeGreaterThan(0);
  });

  it("in a dish with something beside it too", () => {
    const [row] = parseFoodText("6 chicken bites with chips");
    expect(row.check?.readAs).toBe("900g of chicken, 165g of chips");
    expect(row.check?.unread).toEqual(["bites"]);
  });

  it("and is never folded into a row that is sure", () => {
    const rows = parseFoodText("chicken, 6 chicken");
    expect(rows).toHaveLength(2);
    expect(rows[0].check).toBeUndefined();
    expect(rows[1].check).toBeDefined();
  });

  it("but not for how a food was cooked, cut or bought", () => {
    for (const text of [
      "grilled chicken",
      "2 large eggs",
      "a small banana",
      "tinned tuna in brine",
      "greggs sausage roll",
      "roast beef",
      "black coffee",
      "wholemeal toast",
      "gluten free bread",
      "2 slices of toast",
      "whole milk",
      "whole wheat bread",
      "carrot sticks",
      "a snickers bar",
      "mint tea",
    ])
      expect(parseFoodText(text)[0].check, text).toBeUndefined();
  });
});

describe("what goes on each, and what goes beside", () => {
  const kcal = (text: string) => total(parseFoodText(text));

  it("one portion of chips goes with six nuggets", () => {
    // The six multiplied the chips too: six portions, 2,118 kcal of them.
    expect(kcal("6 chicken nuggets with chips")).toBe(
      kcal("6 chicken nuggets") + kcal("chips")
    );
    expect(parseFoodText("6 chicken nuggets with chips")[0].name).toBe(
      "6 chicken nuggets with chips"
    );
    expect(kcal("2 weetabix with milk")).toBe(
      kcal("2 weetabix") + kcal("milk")
    );
    expect(kcal("2 sausages with mash")).toBe(
      kcal("2 sausages") + kcal("mash")
    );
  });

  it("a count before sausages and mash is of the sausages", () => {
    expect(kcal("4 sausages and mash")).toBe(kcal("4 sausages") + kcal("mash"));
    // Two suppers, where the dish itself is counted.
    expect(kcal("2 fish and chips")).toBe(2 * kcal("fish and chips"));
  });

  it("butter goes on each slice, and milk in each cup", () => {
    expect(kcal("2 toast with butter")).toBe(2 * kcal("toast with butter"));
    expect(kcal("2 teas with milk")).toBe(2 * kcal("tea with milk"));
    expect(kcal("2 bagels with cream cheese")).toBe(
      2 * kcal("bagel with cream cheese")
    );
  });
});

describe("the commas inside a number", () => {
  it("are taken out, and those between foods are kept", () => {
    for (const [typed, read] of [
      ["1,5 bananas", "1.5 bananas"],
      ["eggs, 1,5kg chicken", "eggs, 1.5kg chicken"],
      ["1,500g potatoes", "1500g potatoes"],
      ["2 eggs, 1,500 ml water", "2 eggs, 1500 ml water"],
      ["chicken 1,500g, rice", "chicken 1500g, rice"],
      ["2 eggs,100g ham", "2 eggs,100g ham"],
      ["eggs 2,100g ham", "eggs 2,100g ham"],
    ])
      expect(withoutNumberCommas(typed)).toBe(read);
  });
});

describe("names a phone types its own way", () => {
  it("reads curly apostrophes and accents", () => {
    expect(parseFoodText("shepherd’s pie")[0].calories).toBe(
      parseFoodText("shepherd's pie")[0].calories
    );
    expect(parseFoodText("crème fraîche")[0].unrecognized).toBeUndefined();
  });

  it("reads one of a food named in the plural", () => {
    expect(parseFoodText("a chicken nugget")[0].calories).toBe(44);
    expect(parseFoodText("a digestive")[0].calories).toBe(69);
  });

  it("reads a name that opens with a number as the name", () => {
    expect(parseFoodText("7up")).toHaveLength(1);
    expect(parseFoodText("7up")[0].calories).toBe(
      parseFoodText("lemonade")[0].calories
    );
    expect(parseFoodText("7 up")[0].name).toBe("7 up");
    // Nor is "2 g and t" two grams of something.
    expect(parseFoodText("2 g and t")[0].calories).toBe(
      2 * parseFoodText("gin and tonic")[0].calories
    );
  });
});

describe("the food being typed, without its amount", () => {
  it.each([
    ["2 eggs, 200g chick", "chick"],
    ["a dozen eg", "eg"],
    ["2 slices of ha", "ha"],
    ["a tin of tun", "tun"],
    ["hobnobs", "hobnobs"],
    ["7 up", "7 up"],
    ["3 eggs 1 toa", "toa"],
    ["coffee with 2 sug", "sug"],
    ["glass of 7 up", "7 up"],
    ["double cr", "double cr"],
    ["Heinz Beanz", "Heinz Beanz"],
    ["1,5 bana", "bana"],
    ["2 slices toast 10g but", "but"],
  ])("%s is %s", (typed, words) => {
    expect(foodSearchWords(typed)).toBe(words);
  });

  it("offers foods after a measure, and keeps it when one is tapped", () => {
    expect(getFoodSuggestions("2 slices of ha")[0].name).toBe("Haddock");
    expect(applyFoodSuggestionToInput("2 slices of ha", "Ham")).toBe(
      "2 slices of ham"
    );
    expect(applyFoodSuggestionToInput("a dozen eg", "Eggs")).toBe(
      "a dozen eggs"
    );
    expect(applyFoodSuggestionToInput("3 eggs 1 toa", "Toast")).toBe(
      "3 eggs 1 toast"
    );
    expect(applyFoodSuggestionToInput("6 chicken nug", "Chicken nuggets")).toBe(
      "6 chicken nuggets"
    );
  });
});
