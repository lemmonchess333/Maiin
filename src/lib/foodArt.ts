/**
 * The Food diary's pictures (DS4, DESIGN_GUIDE §14m rule 25): every row
 * that stands for a meal carries one. A meal's own photo, read from the
 * device (Food9), comes first; this file picks our drawing for a meal
 * without one, from the names it was logged under, and words the diary's
 * empty day. Pure, so it is tested without rendering the diary.
 */
import { FOOD_ART, type FoodArtKind } from "@/lib/foodArt.data";

/** The diary's line on a day with nothing logged. Never "No … yet". */
export function emptyDiaryLine(isToday: boolean): string {
  return isToday
    ? "Meals you log today show here."
    : "Nothing was logged on this day.";
}

/* Each drawing and the words in a meal's name that call for it, checked
   in this order: the first kind with a word in the name wins, so "egg
   sandwich" is bread, "chicken salad" a salad, "protein shake" a shake,
   "chicken curry" a curry and "salmon & veg" fish: the dish is the
   drawing, and its ingredients come after. Whole words only, so "tea"
   is not found in "steak". */
const FOOD_ART_WORDS: readonly [FoodArtKind, readonly string[]][] = [
  [
    "shake",
    [
      "shake",
      "shakes",
      "milkshake",
      "milkshakes",
      "smoothie",
      "smoothies",
      "whey",
      "casein",
      "protein drink",
      "meal replacement",
    ],
  ],
  [
    "drink",
    [
      "coffee",
      "latte",
      "cappuccino",
      "espresso",
      "americano",
      "flat white",
      "mocha",
      "tea",
      "matcha",
      "juice",
      "milk",
      "cola",
      "coke",
      "beer",
      "wine",
      "lemonade",
      "kombucha",
    ],
  ],
  [
    "bar",
    [
      "protein bar",
      "granola bar",
      "cereal bar",
      "energy bar",
      "snack bar",
      "oat bar",
      "bar",
      "bars",
      "flapjack",
      "flapjacks",
    ],
  ],
  [
    "crisps",
    [
      "crisps",
      "potato chips",
      "tortilla chips",
      "nachos",
      "popcorn",
      "pretzels",
      "rice cake",
      "rice cakes",
      "crackers",
      "corn cakes",
    ],
  ],
  ["pizza", ["pizza", "pizzas", "calzone", "margherita", "pepperoni"]],
  [
    "burger",
    ["burger", "burgers", "cheeseburger", "hamburger", "slider", "sliders"],
  ],
  [
    "wrap",
    [
      "wrap",
      "wraps",
      "burrito",
      "burritos",
      "fajita",
      "fajitas",
      "quesadilla",
      "taco",
      "tacos",
      "kebab",
      "shawarma",
      "gyros",
      "tortilla",
    ],
  ],
  [
    "pancakes",
    [
      "pancake",
      "pancakes",
      "waffle",
      "waffles",
      "french toast",
      "crepe",
      "crepes",
    ],
  ],
  [
    "soup",
    [
      "soup",
      "soups",
      "broth",
      "chowder",
      "bisque",
      "stew",
      "casserole",
      "goulash",
      "chilli",
      "chili",
    ],
  ],
  [
    "curry",
    [
      "curry",
      "curries",
      "tikka",
      "masala",
      "korma",
      "biryani",
      "madras",
      "jalfrezi",
      "dhal",
      "dahl",
      "dal",
      "rendang",
      "katsu",
      "teriyaki bowl",
      "poke bowl",
      "rice bowl",
    ],
  ],
  [
    "noodles",
    [
      "noodle",
      "noodles",
      "ramen",
      "udon",
      "pho",
      "pad thai",
      "chow mein",
      "lo mein",
      "stir fry",
      "stir-fry",
      "yakisoba",
      "laksa",
    ],
  ],
  ["salad", ["salad", "slaw", "coleslaw"]],
  [
    "sweet",
    [
      "chocolate",
      "biscuit",
      "biscuits",
      "cookie",
      "cookies",
      "cake",
      "brownie",
      "muffin",
      "donut",
      "doughnut",
      "ice cream",
      "gelato",
      "dessert",
      "pudding",
      "sweets",
      "candy",
      "pastry",
    ],
  ],
  [
    "bread",
    [
      "sandwich",
      "toast",
      "bread",
      "bagel",
      "bagels",
      "roll",
      "croissant",
      "pitta",
      "pita",
      "sub",
      "panini",
      "crumpet",
      "crumpets",
      "sourdough",
      "baguette",
      "ciabatta",
    ],
  ],
  [
    "yogurt",
    [
      "yoghurt",
      "yogurt",
      "skyr",
      "quark",
      "kefir",
      "cottage cheese",
      "fromage frais",
    ],
  ],
  [
    "bowl",
    [
      "oats",
      "oatmeal",
      "porridge",
      "cereal",
      "granola",
      "muesli",
      "weetabix",
      "bowl",
    ],
  ],
  [
    "fish",
    [
      "salmon",
      "tuna",
      "cod",
      "haddock",
      "mackerel",
      "sardines",
      "trout",
      "sea bass",
      "seabass",
      "halibut",
      "fish",
      "prawn",
      "prawns",
      "shrimp",
      "scallops",
      "calamari",
      "sushi",
      "sashimi",
      "seafood",
    ],
  ],
  [
    "grains",
    [
      "pasta",
      "spaghetti",
      "penne",
      "fusilli",
      "tagliatelle",
      "macaroni",
      "lasagne",
      "lasagna",
      "ravioli",
      "gnocchi",
      "rice",
      "risotto",
      "quinoa",
      "couscous",
      "potato",
      "potatoes",
      "fries",
      "chips",
      "paella",
    ],
  ],
  [
    "eggs",
    ["egg", "eggs", "omelette", "omelet", "frittata", "shakshuka", "scrambled"],
  ],
  [
    "steak",
    [
      "steak",
      "sirloin",
      "ribeye",
      "rump",
      "beef",
      "brisket",
      "lamb",
      "venison",
      "mince",
      "bolognese",
      "meatballs",
    ],
  ],
  [
    "protein",
    [
      "chicken",
      "turkey",
      "pork",
      "duck",
      "ham",
      "bacon",
      "sausage",
      "sausages",
      "tofu",
      "tempeh",
      "seitan",
      "quorn",
      "edamame",
    ],
  ],
  [
    "nuts",
    [
      "nuts",
      "nut",
      "almonds",
      "almond",
      "peanuts",
      "peanut",
      "cashews",
      "cashew",
      "walnuts",
      "walnut",
      "pistachios",
      "pistachio",
      "pecans",
      "pecan",
      "hazelnuts",
      "macadamia",
      "trail mix",
    ],
  ],
  /* After the meats and bread: "salmon & veg" is fish, "avocado toast" is bread. */
  ["salad", ["vegetables", "veg", "greens", "broccoli", "spinach", "avocado"]],
  [
    "fruit",
    [
      "fruit",
      "apple",
      "banana",
      "orange",
      "berries",
      "blueberries",
      "strawberries",
      "raspberries",
      "grapes",
      "mango",
      "pear",
      "kiwi",
      "melon",
      "pineapple",
      "peach",
      "plum",
      "satsuma",
      "clementine",
      "tangerine",
      "watermelon",
    ],
  ],
];

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MATCHERS = FOOD_ART_WORDS.map(
  ([kind, words]) =>
    [
      kind,
      new RegExp(`(?:^|[^a-z])(?:${words.map(escape).join("|")})(?:$|[^a-z])`),
    ] as const
);

/**
 * The drawing for a diary row whose meal has no photo of its own (§14m rule
 * 25: a row that stands for a meal carries its own picture). Read from
 * the names the meal was logged under, its own first, then its items'; a
 * name that places nothing gets the plate.
 */
export function foodArtUrl(kind: FoodArtKind): string {
  const base = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
  return `${base}/${FOOD_ART[kind].src}`;
}

export function foodArtKindFor(names: readonly string[]): FoodArtKind {
  for (const raw of names) {
    const name = raw.toLowerCase();
    for (const [kind, matcher] of MATCHERS) if (matcher.test(name)) return kind;
  }
  return "plate";
}
