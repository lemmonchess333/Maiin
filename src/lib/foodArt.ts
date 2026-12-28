/**
 * The Food diary's pictures (DS4, DESIGN_GUIDE §14m rule 25): every row
 * that stands for a meal carries one. A meal's own photo, read from the
 * device (Food9), comes first; this file picks our drawing for a meal
 * without one, from the names it was logged under, and words the log's
 * heading and its empty day. Pure, so it is tested without rendering the diary.
 */
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { FOOD_ART, type FoodArtKind } from "@/lib/foodArt.data";
import { formatShortWeekdayDayMonth, formatWeekday } from "@/utils/formatters";

/** What a day's log is headed: "Today’s log", "Friday’s log" within the
 *  week behind today, and past that the date, since a weekday alone would
 *  name another day. */
export function logHeading(date: string, today: string): string {
  if (date === today) return "Today’s log";
  const day = parseLocalDate(date);
  const weekAgo = localDateString(addLocalDays(parseLocalDate(today), -6));
  return date >= weekAgo && date < today
    ? `${formatWeekday(day)}’s log`
    : `Log for ${formatShortWeekdayDayMonth(day)}`;
}

/** The diary's line on a day with nothing logged. Never "No … yet". */
export function emptyDiaryLine(isToday: boolean): string {
  return isToday
    ? "Meals you log today show here."
    : "Nothing was logged on this day.";
}

/* Each drawing and the words in a meal's name that call for it, checked
   in this order: the first kind with a word in the name wins, so "egg
   sandwich" is bread, "chicken salad" a salad and "protein shake" a
   drink: the dish is the drawing, and its ingredients come after. Whole
   words only, so "tea" is not found in "steak".

   A word goes to a drawing that could be that food, never to one that
   shows another (21 December 2026): "grains" is a bowl of tomato pasta,
   so only pasta gets it, and "plate" is salmon with rice and broccoli, so
   fish and rice do. "Salmon & veg" drew a chicken breast and "chicken &
   rice" drew pasta; soup and chilli drew porridge. */
const FOOD_ART_WORDS: readonly [FoodArtKind, readonly string[]][] = [
  ["fruit", ["juice", "smoothie"]],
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
      "milk",
      "shake",
      "cola",
      "coke",
      "beer",
      "wine",
      "lemonade",
      "kombucha",
    ],
  ],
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
      "dessert",
      "sweets",
      "candy",
      "crisps",
      "popcorn",
      "nuts",
      "almonds",
      "peanuts",
      "bar",
      "flapjack",
    ],
  ],
  ["salad", ["salad", "slaw", "stir fry", "poke", "buddha bowl"]],
  [
    "bread",
    [
      "sandwich",
      "toast",
      "bread",
      "bagel",
      "wrap",
      "burrito",
      "burger",
      "pizza",
      "roll",
      "croissant",
      "pancake",
      "pancakes",
      "waffle",
      "waffles",
      "pitta",
      "pita",
      "tortilla",
      "sub",
      "panini",
      "crumpet",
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
      "yoghurt",
      "yogurt",
      "skyr",
    ],
  ],
  [
    "grains",
    [
      "pasta",
      "spaghetti",
      "penne",
      "rigatoni",
      "fusilli",
      "farfalle",
      "tagliatelle",
      "linguine",
      "ravioli",
      "tortellini",
      "orzo",
      "macaroni",
      "carbonara",
      "bolognese",
      "lasagne",
      "lasagna",
      "gnocchi",
    ],
  ],
  ["eggs", ["egg", "eggs", "omelette", "omelet", "frittata", "shakshuka"]],
  /* Fish before the meats: the plate is a fish supper. */
  [
    "plate",
    [
      "salmon",
      "tuna",
      "cod",
      "haddock",
      "mackerel",
      "trout",
      "fish",
      "prawn",
      "prawns",
      "shrimp",
      "sushi",
    ],
  ],
  [
    "protein",
    [
      "chicken",
      "beef",
      "steak",
      "pork",
      "lamb",
      "turkey",
      "mince",
      "ham",
      "bacon",
      "sausage",
      "sausages",
      "meatballs",
    ],
  ],
  /* After the meats: "chicken & rice" is the chicken, and "salmon & veg"
     the salmon. No meat is ever drawn for a name that says there is none:
     tofu and beans get the greens. */
  [
    "salad",
    [
      "tofu",
      "tempeh",
      "falafel",
      "lentils",
      "beans",
      "chickpeas",
      "hummus",
      "vegetables",
      "veg",
      "greens",
      "broccoli",
      "spinach",
    ],
  ],
  ["plate", ["rice", "risotto", "paella"]],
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
