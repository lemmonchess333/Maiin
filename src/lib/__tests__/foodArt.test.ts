/**
 * The Food diary's drawings (DS4, DESIGN_GUIDE §14m rule 25): every row
 * without a photo gets one of ours, chosen from its name and bound to the
 * drawing it was cut from, and an empty day never reads "No … yet".
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  emptyDiaryLine,
  foodArtKindFor,
  foodArtUrl,
  logHeading,
} from "../foodArt";
import { FOOD_ART, FOOD_ART_KINDS, type FoodArtKind } from "../foodArt.data";

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const repoFile = (path: string) => readFileSync(resolve(process.cwd(), path));

describe("logHeading", () => {
  const today = "2026-12-27"; // a Sunday
  it.each([
    [today, "Today’s log"],
    ["2026-12-26", "Saturday’s log"],
    ["2026-12-21", "Monday’s log"],
    // A week back is another Sunday, so the date says which.
    ["2026-12-20", "Log for Sun 20 Dec"],
    ["2026-12-28", "Log for Mon 28 Dec"],
  ])("heads %s", (date, words) => {
    expect(logHeading(date, today)).toBe(words);
  });
});

describe("emptyDiaryLine", () => {
  it("never heads the diary with 'No … yet'", () => {
    for (const line of [emptyDiaryLine(true), emptyDiaryLine(false)])
      expect(line).not.toMatch(/^No\b|\byet\b/);
  });
});

const SAMPLE_FOOD_BY_KIND: readonly [string, FoodArtKind][] = [
  // Core 10
  ["Oats & berries", "bowl"],
  ["Scrambled eggs", "eggs"],
  ["Egg sandwich", "bread"],
  ["Chicken salad", "salad"],
  ["Fruit salad", "fruit"],
  ["Chicken & rice", "protein"],
  ["Pasta bolognese", "grains"],
  ["Flat white", "drink"],
  ["Chocolate chip cookie", "sweet"],
  ["Quick add", "plate"],
  // Expansion 11–24
  ["Greek yogurt", "yogurt"],
  ["Protein shake", "shake"],
  ["Protein bar", "bar"],
  ["Salmon & veg", "fish"],
  ["Sirloin steak", "steak"],
  ["Chicken curry", "curry"],
  ["Beef burger", "burger"],
  ["Mixed nuts", "nuts"],
  ["Salt & vinegar crisps", "crisps"],
  ["Tomato soup", "soup"],
  ["Margherita pizza", "pizza"],
  ["Blueberry pancakes", "pancakes"],
  ["Chicken wrap", "wrap"],
  ["Tonkotsu ramen", "noodles"],
  // Expansion 25–60
  ["Honeycrisp apple", "apple"],
  ["Banana", "banana"],
  ["Mixed berries", "berries"],
  ["Satsuma orange", "citrus"],
  ["Red grapes", "grapes"],
  ["Watermelon", "melon"],
  ["Smashed avocado", "avocado"],
  ["Basmati rice", "rice"],
  ["Jacket potato", "potato"],
  ["French fries", "fries"],
  ["Sourdough toast", "toast"],
  ["Sesame bagel", "bagel"],
  ["Butter croissant", "croissant"],
  ["Cornflakes cereal", "cereal"],
  ["Pork sausages", "sausage"],
  ["Smoked bacon", "bacon"],
  ["King prawns", "prawns"],
  ["Salmon sushi", "sushi"],
  ["Cheddar cheese", "cheese"],
  ["Baked beans", "beans"],
  ["Peanut butter", "peanutbutter"],
  ["Crispy tofu", "tofu"],
  ["Roasted vegetables", "vegetables"],
  ["Classic hummus", "hummus"],
  ["Chicken tacos", "taco"],
  ["Steak pie", "pie"],
  ["Green tea", "tea"],
  ["Semi-skimmed milk", "milk"],
  ["Diet coke", "soda"],
  ["Orange juice", "juice"],
  ["Pinot noir wine", "wine"],
  ["Craft IPA beer", "beer"],
  ["Dark chocolate", "chocolate"],
  ["Victoria sponge cake", "cake"],
  ["Vanilla ice cream", "icecream"],
  ["Glazed donut", "donut"],
  // Expansion 61–120
  ["Fresh strawberries", "strawberry"],
  ["Fresh blueberries", "blueberry"],
  ["Sweet cherries", "cherry"],
  ["Ripe mango", "mango"],
  ["Ripe peach", "peach"],
  ["Conference pear", "pear"],
  ["Fresh kiwi", "kiwi"],
  ["Fresh pineapple", "pineapple"],
  ["Fresh coconut", "coconut"],
  ["Steamed broccoli", "broccoli"],
  ["Baby carrots", "carrot"],
  ["Cherry tomatoes", "tomato"],
  ["Sliced cucumber", "cucumber"],
  ["Red bell pepper", "pepper"],
  ["Sweetcorn", "corn"],
  ["Chestnut mushrooms", "mushroom"],
  ["Garden peas", "peas"],
  ["Baby spinach", "spinach"],
  ["Roasted asparagus", "asparagus"],
  ["Boiled eggs", "boiledegg"],
  ["Cheese omelette", "omelette"],
  ["Fried chicken", "friedchicken"],
  ["Buffalo wings", "wings"],
  ["Beef meatballs", "meatballs"],
  ["Lamb chops", "lamb"],
  ["Cod fillet", "whitefish"],
  ["Tuna steak", "tuna"],
  ["Grilled halloumi", "halloumi"],
  ["Mashed potato", "mash"],
  ["Baked sweet potato", "sweetpotato"],
  ["Belgian waffle", "waffle"],
  ["Toasted crumpet", "crumpet"],
  ["Chicken burrito", "burrito"],
  ["Classic hot dog", "hotdog"],
  ["Lamb shish kebab", "kebab"],
  ["Pork gyoza dumplings", "dumplings"],
  ["Beef lasagne", "lasagne"],
  ["Mac and cheese", "maccheese"],
  ["Chicken stir fry", "stirfry"],
  ["Crispy falafel", "falafel"],
  ["Salted popcorn", "popcorn"],
  ["Rice cakes", "ricecake"],
  ["Soft pretzel", "pretzel"],
  ["Blueberry muffin", "muffin"],
  ["Chocolate brownie", "brownie"],
  ["Strawberry cheesecake", "cheesecake"],
  ["Gummy bears", "candy"],
  ["Salted butter", "butter"],
  ["Runny honey", "honey"],
  ["Strawberry jam", "jam"],
  ["Extra virgin olive oil", "oliveoil"],
  ["Fresh guacamole", "guacamole"],
  ["Iced latte", "icedcoffee"],
  ["Berry smoothie", "smoothie"],
  ["Matcha latte", "matcha"],
  ["Hot chocolate", "hotchocolate"],
  ["Sparkling water", "water"],
  ["Aperol spritz", "cocktail"],
  ["Creatine supplement", "supplement"],
  ["Running energy gel", "energygel"],
  // Expansion 121–200
  ["Fresh raspberries", "raspberry"],
  ["Fresh blackberries", "blackberry"],
  ["Fresh lemon", "lemon"],
  ["Fresh lime", "lime"],
  ["Pink grapefruit", "grapefruit"],
  ["Ripe plum", "plum"],
  ["Fresh apricot", "apricot"],
  ["Pomegranate seeds", "pomegranate"],
  ["Fresh figs", "fig"],
  ["Medjool dates", "dates"],
  ["Cantaloupe melon", "cantaloupe"],
  ["Fresh papaya", "papaya"],
  ["Fresh cranberries", "cranberry"],
  ["Passion fruit", "passionfruit"],
  ["Dragon fruit", "dragonfruit"],
  ["Red onion", "onion"],
  ["Fresh garlic", "garlic"],
  ["Steamed cauliflower", "cauliflower"],
  ["Green cabbage", "cabbage"],
  ["Romaine lettuce", "lettuce"],
  ["Celery sticks", "celery"],
  ["Grilled courgette", "courgette"],
  ["Roasted aubergine", "aubergine"],
  ["Roasted beetroot", "beetroot"],
  ["Steamed green beans", "greenbeans"],
  ["Curly kale", "kale"],
  ["Brussels sprouts", "brussels"],
  ["Buttered leeks", "leek"],
  ["Roast parsnips", "parsnip"],
  ["Red radishes", "radish"],
  ["Spring onions", "springonion"],
  ["Red chilli pepper", "chilli"],
  ["Butternut squash", "pumpkin"],
  ["Green olives", "olives"],
  ["Steamed edamame", "edamame"],
  ["Grilled pork chop", "porkchop"],
  ["BBQ pork ribs", "ribs"],
  ["Seared duck breast", "duck"],
  ["Roast turkey breast", "turkey"],
  ["Lean beef mince", "mince"],
  ["Carved deli ham", "ham"],
  ["Sliced salami", "salami"],
  ["Grilled mackerel", "mackerel"],
  ["Dressed crab", "crab"],
  ["Steamed mussels", "mussels"],
  ["Crispy calamari", "calamari"],
  ["Cottage cheese", "cottagecheese"],
  ["Red lentil dhal", "lentils"],
  ["French baguette", "baguette"],
  ["Toasted pita", "pita"],
  ["Garlic naan", "naan"],
  ["Garlic bread", "garlicbread"],
  ["Sausage roll", "sausageroll"],
  ["Quiche lorraine", "quiche"],
  ["Mushroom risotto", "risotto"],
  ["Seafood paella", "paella"],
  ["Tri-colour quinoa", "quinoa"],
  ["Herbed couscous", "couscous"],
  ["Potato gnocchi", "gnocchi"],
  ["Chicken quesadilla", "quesadilla"],
  ["Loaded nachos", "nachos"],
  ["Crispy hash browns", "hashbrown"],
  ["Crispy onion rings", "onionrings"],
  ["Sunday roast dinner", "roastdinner"],
  ["Roasted almonds", "almonds"],
  ["Salted peanuts", "peanuts"],
  ["Walnut halves", "walnuts"],
  ["Roasted pistachios", "pistachios"],
  ["Chia seeds", "seeds"],
  ["Salted crackers", "crackers"],
  ["Tomato ketchup", "ketchup"],
  ["Mayonnaise", "mayo"],
  ["Tomato salsa", "salsa"],
  ["Basil pesto", "pesto"],
  ["Soy sauce", "soysauce"],
  ["Digestive biscuit", "biscuit"],
  ["Vanilla cupcake", "cupcake"],
  ["Baked apple pie", "applepie"],
  ["Chocolate pudding", "pudding"],
  ["Brown sugar", "sugar"],
];

describe("foodArtKindFor", () => {
  it("covers every single one of the 200 natural-colour v2 kinds", () => {
    expect(FOOD_ART_KINDS).toHaveLength(200);
    const covered = new Set(SAMPLE_FOOD_BY_KIND.map(([, kind]) => kind));
    expect(covered).toEqual(new Set(FOOD_ART_KINDS));
  });

  it.each(SAMPLE_FOOD_BY_KIND)("%s gets the %s drawing", (name, kind) => {
    expect(foodArtKindFor([name])).toBe(kind);
  });

  it.each<[string, FoodArtKind]>([
    ["Chicken pasta", "grains"],
    ["Rigatoni with prawns", "grains"],
    ["Egg fried rice", "rice"],
    ["Tofu & rice", "tofu"],
    ["Beef chilli", "soup"],
    ["Chilli con carne", "soup"],
    ["Chilli chicken", "protein"],
    ["Chilli", "soup"],
    ["Fish and chips", "whitefish"],
    ["Bangers and mash", "sausage"],
    ["Orange squash", "juice"],
    ["Mince pie", "pie"],
    ["Soy milk", "milk"],
    ["Almond milk", "milk"],
    ["Coconut milk", "milk"],
    ["Coconut oil", "oliveoil"],
    ["Coconut water", "juice"],
    ["Sugar snap peas", "peas"],
    ["Rich tea biscuit", "biscuit"],
    ["Custard cream", "biscuit"],
    ["Wine gums", "candy"],
    ["Steak and ale pie", "pie"],
    ["Cocktail sausages", "sausage"],
    ["Prawn cocktail crisps", "crisps"],
    ["Prawn cocktail", "prawns"],
    ["Fruit cocktail", "fruit"],
    ["Corn flakes", "cereal"],
    ["Corn on the cob", "corn"],
    ["Rice krispies", "cereal"],
    ["Creme egg", "chocolate"],
    ["Fish cakes", "fish"],
    ["Tea cakes", "bread"],
    ["Black pudding", "sausage"],
    ["Spag bol", "grains"],
    ["Pepperoni", "salami"],
    ["Pepperoni pizza", "pizza"],
    ["Strawberries and cream", "strawberry"],
    ["Cream cheese", "cheese"],
    ["Double cream", "milk"],
    ["Monster munch", "crisps"],
    ["Monster", "soda"],
    ["Lemon drizzle", "cake"],
    ["99 flake", "icecream"],
    ["Flake", "chocolate"],
    ["Sticky toffee pudding", "pudding"],
    ["Toffees", "candy"],
    ["Muller corner", "yogurt"],
  ])("resolves compound precedence: %s -> %s", (name, kind) => {
    expect(foodArtKindFor([name])).toBe(kind);
  });

  it("matches whole words only", () => {
    expect(foodArtKindFor(["Steak"])).not.toBe("tea");
    expect(foodArtKindFor(["Watermelon"])).toBe("melon");
    expect(foodArtKindFor(["Pancakes"])).toBe("pancakes");
  });

  it("serves every cut-out under the app's base path", () => {
    for (const kind of FOOD_ART_KINDS) {
      expect(foodArtUrl(kind)).toMatch(new RegExp(`/${FOOD_ART[kind].src}$`));
    }
  });

  it("falls back to the items' names, then the plate", () => {
    expect(foodArtKindFor(["Lunch", "Turkey"])).toBe("turkey");
    expect(foodArtKindFor([])).toBe("plate");
  });
});

const kinds = Object.keys(FOOD_ART) as FoodArtKind[];

describe("food art cut-outs", () => {
  it.each(kinds)("%s is cut from its drawing", (kind) => {
    const art = FOOD_ART[kind];
    expect(art.source).toBe(`docs/food-art/${kind}.jpg`);
    expect(
      sha(repoFile(art.source)),
      `${art.source} changed: re-run npm run art:food`
    ).toBe(art.sourceSha256);
    expect(sha(repoFile(`public/${art.src}`))).toBe(art.sha256);
  });

  it("records how each drawing was made", () => {
    const provenance = JSON.parse(
      repoFile("docs/food-art/provenance.json").toString()
    ) as { art: Record<string, { sha256: string; prompt: string }> };
    for (const kind of kinds) {
      expect(provenance.art[kind]?.sha256).toBe(FOOD_ART[kind].sourceSha256);
      expect(provenance.art[kind]?.prompt.length).toBeGreaterThan(100);
    }
  });
});
