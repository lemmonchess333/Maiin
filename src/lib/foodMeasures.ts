/**
 * What a slice, a bottle or a handful of a food holds, for the typed-meal
 * reader.
 *
 * Without these a count of a measure counted whole servings: "a bottle of
 * wine" was one 148 ml glass, 125 kcal, and "a slice of cheese" and "a
 * handful of nuts" were whatever the row's serving happened to be. Weights
 * are the usual UK pack, pour or cut, rounded. A measure with no weight for
 * the food is a guess, and the reader says so rather than logging it.
 */

/** [foods, grams or ml] in the unit the food's own row is measured in. */
type Holds = readonly [foods: string, amount: number];

const SPIRITS = "vodka|gin|whisky|whiskey|rum|brandy|tequila";
const WINES = "wine|prosecco|champagne|sparkling wine|cava|fizz";
const BEERS = "beer|lager|bitter|ale|pale ale|ipa|real ale|craft beer";
const SOFT =
  "coke|diet coke|cola|soda|lemonade|7up|7 up|sprite|fanta|tango|water|sparkling water|orange juice|apple juice|juice|smoothie";
const NUTS =
  "nuts|mixed nuts|almonds|cashews|peanuts|walnuts|pistachios|hazelnuts|pecans|brazil nuts|trail mix|raisins|bombay mix";
const SOFT_FRUIT =
  "berries|blueberries|strawberries|raspberries|blackberries|grapes|cherries";
const COOKED = "rice|brown rice|pasta|couscous|quinoa|noodles|lentils";
const VEG =
  "peas|sweetcorn|corn|beans|baked beans|kidney beans|chickpeas|mixed vegetables|vegetables|veg|mash|mashed potato";

const MEASURES: Record<string, readonly Holds[]> = {
  slice: [
    ["ham|cheese|cheddar|bacon|back bacon", 25],
    ["turkey|chicken|beef|pork|lamb", 30],
    ["mozzarella|brie|feta|goats cheese", 30],
    ["tomato", 17],
    ["cucumber", 6],
    ["onion", 10],
    ["watermelon|melon", 150],
    ["pineapple", 40],
    ["baguette|french stick|ciabatta", 30],
    ["brioche", 35],
    ["pate", 40],
    ["salmon", 25],
  ],
  square: [["chocolate|chocolate bar|dairy milk|galaxy", 7]],
  bar: [["chocolate", 45]],
  bottle: [
    [WINES, 750],
    [SPIRITS, 700],
    [BEERS, 330],
    [SOFT, 500],
    ["milk", 568],
  ],
  can: [[SOFT, 330]],
  carton: [["juice|orange juice|apple juice|smoothie", 200]],
  tin: [
    ["tuna", 110],
    ["sardines|mackerel", 92],
    ["baked beans|beans|spaghetti hoops|tinned spaghetti|rice pudding", 400],
    ["soup|tomato soup|chicken soup|mushroom soup|vegetable soup", 400],
    ["chickpeas|kidney beans|butter beans|lentils", 240],
    ["sweetcorn|corn", 165],
  ],
  "small glass": [["wine", 125]],
  "medium glass": [["wine", 175]],
  "large glass": [["wine", 250]],
  shot: [[SPIRITS, 25]],
  single: [[SPIRITS, 25]],
  double: [
    [SPIRITS, 50],
    ["espresso", 60],
  ],
  scoop: [
    ["ice cream", 60],
    ["mash|mashed potato", 60],
  ],
  handful: [
    [NUTS, 30],
    [SOFT_FRUIT, 80],
    ["spinach|kale|lettuce", 30],
    ["cheese|cheddar|mozzarella", 25],
    ["crisps|tortilla chips|popcorn", 15],
    ["chips|fries", 50],
  ],
  knob: [["butter|spreadable butter", 10]],
  drizzle: [
    ["olive oil|coconut oil", 5],
    ["honey", 10],
  ],
  splash: [
    [
      "milk|semi-skimmed milk|semi skimmed milk|skimmed milk|soya milk|soy milk|oat milk|almond milk",
      30,
    ],
    ["olive oil", 5],
  ],
  dollop: [
    ["mayo|mayonnaise|ketchup|hummus|houmous", 20],
    ["yogurt|yoghurt|greek yogurt|creme fraiche|cream", 45],
  ],
  tbsp: [
    [COOKED, 40],
    [VEG, 30],
    ["yogurt|yoghurt|greek yogurt|cottage cheese", 45],
    ["sugar|oats|granola|muesli", 12],
    ["hummus|houmous|raisins|nuts|almonds|peanuts", 15],
    ["milk|semi-skimmed milk|skimmed milk|oat milk", 15],
  ],
  tsp: [["milk|semi-skimmed milk|skimmed milk|oat milk", 5]],
  pot: [
    ["yogurt|yoghurt|greek yogurt", 150],
    ["hummus|houmous", 200],
  ],
  fillet: [
    ["salmon", 130],
    ["cod|fish", 120],
    ["mackerel", 80],
    ["chicken|chicken breast", 150],
    ["turkey", 125],
  ],
  breast: [["chicken|duck|turkey", 150]],
  loaf: [["bread|sourdough", 800]],
};

/** A measure that means one helping of whatever is in it. */
const HELPINGS = new Set([
  "portion",
  "serving",
  "helping",
  "plate",
  "plateful",
  "bowl",
  "bowlful",
  "cup",
]);
/** These hold one serving of a drink or a soup, and nothing known of
 *  anything else. */
const VESSELS = new Set(["glass", "mug", "can", "tin", "bottle", "carton"]);
/** One of these is one bag, of the foods sold in small ones. */
const PACKS = new Set(["bag", "pack", "packet"]);
const SMALL_BAGS =
  /crisps|chips|fries|popcorn|sandwich|sushi|maltesers|twix|bounty|cheddars|prawn crackers|doritos|walkers|wotsits|monster munch|quavers|skips|hula hoops|rolos/;

const ALIASES: Record<string, string> = {
  tablespoon: "tbsp",
  teaspoon: "tsp",
  tub: "pot",
  stubby: "bottle",
};

const UNIT_WORDS = [
  ...new Set([
    ...Object.keys(MEASURES).filter((unit) => !unit.includes(" ")),
    ...HELPINGS,
    ...VESSELS,
    ...PACKS,
    ...Object.keys(ALIASES),
    "rasher",
    "piece",
    "chunk",
    "wedge",
    "stick",
    "clove",
    "spear",
    "link",
    "spoon",
    "spoonful",
    "punnet",
    "bunch",
    "jar",
    "jug",
    "box",
    "tray",
    "strip",
    "sheet",
  ]),
].sort((a, b) => b.length - a.length);

const PLURAL = "(?:es|s)?";
const SIZE = "small|medium|large|big|heaped|level|rounded|good|whole|full";
const BEFORE_RE = new RegExp(
  `^(?:(${SIZE})\\s+)?(${UNIT_WORDS.join("|")})${PLURAL}\\s+(?:of\\s+)?(.+)$`
);
/** "ham slices", "bacon rashers", "salmon fillets". */
const AFTER_RE = new RegExp(
  `^(.+?)\\s+(slice|rasher|fillet|square|bar|piece|stick|chunk|wedge)${PLURAL}$`
);

/** Written after a food, these are a cut of it only where the food comes that
 *  way: a "strawberry bar" is not strawberries, nor are "halloumi sticks"
 *  plain halloumi. */
const COMES_IN: Record<string, RegExp> = {
  bar: /\b(?:chocolate|dairy milk|galaxy|snickers|twix|bounty|kit ?kat|milky way|wispa|twirl|yorkie|freddo|flake)$/,
  stick: /\b(?:carrot|celery|cucumber|pepper|courgette|apple)s?$/,
};

export interface Measure {
  unit: string;
  /** "small", "large": which glass. */
  size?: string;
  /** The words for the food in it. */
  food: string;
  /** Written after the food: "ham slices". */
  after?: boolean;
}

/** The measure a food was counted in: "slices of ham" is a slice, of ham. */
export function takeMeasure(text: string): Measure | null {
  const before = text.match(BEFORE_RE);
  if (before) {
    const unit = ALIASES[before[2]] ?? before[2];
    return { unit, size: before[1], food: before[3] };
  }
  const after = text.match(AFTER_RE);
  if (!after || COMES_IN[after[2]]?.test(after[1]) === false) return null;
  return { unit: after[2], food: after[1], after: true };
}

/** The grams or ml in one of the measure, or null when it is not known.
 *  `isFood` says whether a name is the food that was typed. */
export function measureHolds(
  measure: Measure,
  isFood: (name: string) => boolean
): number | null {
  const sized = measure.size
    ? MEASURES[`${measure.size} ${measure.unit}`]
    : undefined;
  for (const [foods, amount] of sized ?? MEASURES[measure.unit] ?? [])
    if (foods.split("|").some(isFood)) return amount;
  return null;
}

/** One of the measure is one serving of the food: "a bowl of cereal", "a
 *  cup of tea", "2 bags of crisps". */
export function isOneServing(
  measure: Measure,
  food: string,
  inMl: boolean
): boolean {
  if (HELPINGS.has(measure.unit)) return true;
  if (VESSELS.has(measure.unit)) return inMl || food.includes("soup");
  if (PACKS.has(measure.unit)) return SMALL_BAGS.test(food);
  return false;
}
