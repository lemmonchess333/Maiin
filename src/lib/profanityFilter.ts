/**
 * Client-side profanity filter for UGC inputs.
 *
 * App Store Guideline 1.2 requires "objectionable content filter"
 * for user-generated content. This wrapper around `leo-profanity`
 * is the client-facing half of that filter — gives the user
 * inline feedback at the composer level ("your post contains
 * objectionable language. Reword it and try again."). The server-side mirror
 * in `functions/profanityFilter.js` is the definitive gate —
 * client validation is a UX nicety, the server is the trust
 * boundary.
 *
 * Why leo-profanity over bad-words: `bad-words@4` has a broken
 * CJS export (requires a non-existent `./badwords.js`).
 * leo-profanity ships clean CJS + ESM, is actively maintained,
 * and the English list (~250 words) covers App Review's bar
 * without aggressive false-positives on legitimate fitness
 * language like "ripped" or "smashed".
 *
 * The filter operates on full strings, not per-word — so a caption
 * like "ate a whole pizza, what a beast" doesn't fire on "beast",
 * but "f*** this hill" does.
 *
 * App code loads this through `wordFilter.ts` (`loadWordFilter`,
 * `useWordFilter`), never with a static import: the lists are about
 * 100 KB, and a static import puts them in every screen that reaches a
 * composer or a Circle name. `eagerGraph.test.ts` holds those screens to
 * it.
 */

import englishWords from "leo-profanity/dictionary/default.json";
import { containsHateTerm } from "./hateTerms";

// Importing the English dictionary JSON directly drops ~88 KB of unused
// French and Russian wordlists from the bundle. What is read as a listed
// word is this file's own rule (`listedSpans`).

/* Words on leo-profanity's list that this app's people use every day: a
   snatch is an Olympic lift, runners' nipples chafe, a hard session is
   hardcore, and "well done xx" is a kiss. */
export const UNLISTED_WORDS: readonly string[] = [
  "snatch",
  "hardcore",
  "nipple",
  "nipples",
  "xx",
  "xxx",
];

/* Forms and slurs its list leaves out ("cunt" is on it and "cunts" is not),
   and what people here say: it was written in America, so "boobs" was
   refused and "boobies" and "shag" went up. Anything with "fuck" in it is
   refused by `isListed`, so none is here. Left off on purpose, because a
   runner or a name needs them: bonk, shagged, arse, bum, crap, gash, sissy
   (a squat), dyke (Offa's), Weiner, Fanny, Willy, and Fuk, Mong and Hardon,
   which are people's names. */
export const MORE_WORDS: readonly string[] = [
  "analsex",
  "arschloch",
  "arsebandit",
  "arseholes",
  "arsewipe",
  "arsewipes",
  "assclown",
  "assclowns",
  "asses",
  "assface",
  "asshat",
  "asshats",
  "assholes",
  "asswipe",
  "asswipes",
  "ballgag",
  "ballsack",
  "bastards",
  "batshit",
  "battyboy",
  "beastiality",
  "behenchod",
  "bellend",
  "bellends",
  "beotch",
  "bhenchod",
  "bhosdike",
  "biatch",
  "biotch",
  "bitchass",
  "bitchin",
  "bitching",
  "bitchy",
  "blowjobs",
  "blyat",
  "bollock",
  "bollocked",
  "bollocking",
  "bollox",
  "boners",
  "boobie",
  "boobies",
  "bullshitter",
  "bullshitting",
  "bumboy",
  "bumsex",
  "buttplug",
  "buttplugs",
  "buttsex",
  "bytch",
  "cameltoe",
  "cazzo",
  "chaturbate",
  "chingchong",
  "chink",
  "chinks",
  "chinky",
  "chutiya",
  "clits",
  "clunge",
  "cockface",
  "cockhead",
  "cockheads",
  "cockmuncher",
  "cocksuck",
  "cocksucker",
  "cocksucking",
  "cocktease",
  "cockwomble",
  "cockwombles",
  "creampies",
  "cuck",
  "cuckold",
  "cuckolds",
  "cucks",
  "cums",
  "cumshot",
  "cumshots",
  "cunilingus",
  "cuntface",
  "cunting",
  "cuntish",
  "cunts",
  "cunty",
  "dago",
  "dagos",
  "darkies",
  "darky",
  "deepthroating",
  "dickbag",
  "dickface",
  "dickfaces",
  "dickhead",
  "dickheads",
  "dickish",
  "dickpic",
  "dickpics",
  "dicks",
  "dickwad",
  "dickwads",
  "dickweed",
  "dildos",
  "dilf",
  "dilfs",
  "dipshit",
  "dipshits",
  "dogshit",
  "dominatrixes",
  "dumbass",
  "dumbasses",
  "ejaculate",
  "ejaculated",
  "ejaculating",
  "fag",
  "faggots",
  "fags",
  "fannyflaps",
  "fatass",
  "fatasses",
  "fck",
  "fcking",
  "fckn",
  "fcks",
  "fcuk",
  "fcuking",
  "felching",
  "fellate",
  "fkin",
  "fking",
  "fkn",
  "fleshlight",
  "flid",
  "flids",
  "fotze",
  "fuker",
  "fukers",
  "fukin",
  "fuking",
  "fukwit",
  "fvck",
  "fvcking",
  "fxck",
  "gangbang",
  "gangbanged",
  "gangbanging",
  "gangbangs",
  "gippo",
  "gippos",
  "gobshite",
  "gobshites",
  "golliwog",
  "golliwogs",
  "gollywog",
  "gollywogs",
  "gook",
  "gooks",
  "gtfo",
  "gypo",
  "gypos",
  "gyppo",
  "gyppos",
  "halfcaste",
  "handjobs",
  "homo",
  "homos",
  "honkies",
  "honky",
  "horny",
  "horseshit",
  "hurensohn",
  "jackshit",
  "jap",
  "japs",
  "jigaboos",
  "jism",
  "jizm",
  "jizzed",
  "jizzing",
  "kaffer",
  "kaffir",
  "kaffirs",
  "kiddieporn",
  "kikes",
  "knobend",
  "knobends",
  "knobhead",
  "knobheads",
  "knobjockey",
  "krauts",
  "kunt",
  "kunts",
  "kurwa",
  "kyke",
  "kykes",
  "kys",
  "ladyboy",
  "ladyboys",
  "lesbo",
  "lezza",
  "lezzas",
  "lezzer",
  "lezzers",
  "lezzie",
  "lezzies",
  "libtard",
  "libtards",
  "lolicon",
  "madarchod",
  "masterbate",
  "masterbated",
  "masterbating",
  "masterbation",
  "masturbated",
  "masturbates",
  "masturbating",
  "masturbation",
  "milfs",
  "minge",
  "mofo",
  "mofos",
  "mongoloid",
  "mongs",
  "muffdiver",
  "necrophile",
  "necrophilia",
  "negroes",
  "niggah",
  "niggahs",
  "niggas",
  "niggaz",
  "niggers",
  "niglet",
  "niglets",
  "nignog",
  "nignogs",
  "nobend",
  "nobends",
  "nobhead",
  "nobheads",
  "nonce",
  "nonces",
  "norks",
  "nudes",
  "nutsack",
  "nymphos",
  "onlyfans",
  "orgasms",
  "orgies",
  "packi",
  "packis",
  "paedo",
  "paedophiles",
  "paedophilia",
  "paedophilic",
  "paedos",
  "pakis",
  "pederast",
  "pedo",
  "pedophiles",
  "pedophilia",
  "pedophilic",
  "pedos",
  "pendejo",
  "pendejos",
  "phuck",
  "phucker",
  "phucking",
  "picaninny",
  "piccaninny",
  "pickaninny",
  "pikey",
  "pikeys",
  "piss",
  "pissed",
  "pisser",
  "pissers",
  "pisses",
  "pissflaps",
  "pisshead",
  "pissheads",
  "pizda",
  "poofs",
  "poofta",
  "pooftas",
  "poofter",
  "poofters",
  "pornhub",
  "pornographic",
  "pornos",
  "pornstar",
  "pornstars",
  "prick",
  "pricks",
  "pube",
  "pussies",
  "putain",
  "queefs",
  "ragheads",
  "redtube",
  "retard",
  "retarded",
  "retards",
  "rimjobs",
  "scheisse",
  "scrote",
  "scrotes",
  "sexting",
  "shag",
  "shagger",
  "shaggers",
  "shagging",
  "shirtlifter",
  "shirtlifters",
  "shitbag",
  "shitbags",
  "shitbox",
  "shitbrain",
  "shite",
  "shited",
  "shites",
  "shitface",
  "shitfaced",
  "shithead",
  "shitheads",
  "shithole",
  "shitholes",
  "shithouse",
  "shithouses",
  "shitless",
  "shitload",
  "shitloads",
  "shits",
  "shitshow",
  "shitstain",
  "shitstains",
  "shitstorm",
  "shitted",
  "shitter",
  "shitters",
  "shittier",
  "shittiest",
  "shitting",
  "skank",
  "skanks",
  "skanky",
  "slag",
  "slags",
  "sluts",
  "slutty",
  "smegma",
  "spacker",
  "spackers",
  "spakka",
  "spastic",
  "spastics",
  "spaz",
  "spazz",
  "spazzes",
  "spearchucker",
  "spick",
  "spicks",
  "spics",
  "spunked",
  "stfu",
  "strapons",
  "stronzo",
  "thot",
  "thots",
  "threesomes",
  "titjob",
  "tittie",
  "titwank",
  "todger",
  "tossers",
  "tosspot",
  "tosspots",
  "towelheads",
  "trannie",
  "trannies",
  "twathead",
  "twatheads",
  "twats",
  "twatted",
  "twatting",
  "twatty",
  "twunt",
  "twunts",
  "upskirting",
  "vaffanculo",
  "wanked",
  "wanker",
  "wankered",
  "wankers",
  "wankfest",
  "wanking",
  "wanks",
  "wankstain",
  "wankstains",
  "wanky",
  "wetbacks",
  "whore",
  "whores",
  "wichser",
  "wigger",
  "wiggers",
  "wog",
  "wogs",
  "wop",
  "wops",
  "xhamster",
  "xvideos",
  "yid",
  "yids",
  "youporn",
  "zipperhead",
  "zoophile",
];

/* Two or three words that are harmless apart. Left off because a session
   can say them: "jack off", "strap on", "hard on", and "kill yourself",
   which is what nobody should do in the first mile. */
export const REFUSED_PHRASES: readonly string[] = [
  "batty boy",
  "beef curtains",
  "blow job",
  "blow jobs",
  "bum boy",
  "bum boys",
  "bum chum",
  "camel jockey",
  "camel jockeys",
  "camel toe",
  "camel toes",
  "carpet muncher",
  "ching chong",
  "deep throat",
  "doggie style",
  "doggy style",
  "dry hump",
  "dry humping",
  "fanny flaps",
  "foot job",
  "fudge packer",
  "gang bang",
  "gang bangs",
  "gas the jews",
  "go kill yourself",
  "golden shower",
  "golden showers",
  "half breed",
  "half caste",
  "hand job",
  "hand jobs",
  "hope you die",
  "jacked off",
  "jacking off",
  "jail bait",
  "jerk off",
  "jerking off",
  "jungle bunnies",
  "jungle bunny",
  "knob jockey",
  "muff diver",
  "nancy boy",
  "neck yourself",
  "pillow biter",
  "porch monkey",
  "porch monkeys",
  "rag head",
  "rag heads",
  "reverse cowgirl",
  "rim job",
  "rim jobs",
  "rug muncher",
  "shirt lifter",
  "shirt lifters",
  "tea bagging",
  "towel head",
  "towel heads",
  "wet dream",
  "wet dreams",
  "white trash",
];

/* What people star out. Only these are looked for under a star: "b*t" and
   "3*8" are not swearing. */
export const STARRED_WORDS: readonly string[] = [
  "arsehole",
  "arseholes",
  "asshole",
  "assholes",
  "bastard",
  "bastards",
  "bitch",
  "bitches",
  "bollocks",
  "bullshit",
  "cock",
  "cocks",
  "cunt",
  "cunts",
  "dick",
  "dickhead",
  "dickheads",
  "dicks",
  "faggot",
  "faggots",
  "fuck",
  "fucked",
  "fucker",
  "fuckers",
  "fuckin",
  "fucking",
  "fucks",
  "motherfucker",
  "motherfuckers",
  "motherfucking",
  "nigga",
  "niggas",
  "nigger",
  "niggers",
  "paki",
  "pakis",
  "pissed",
  "prick",
  "pricks",
  "pussies",
  "pussy",
  "retard",
  "retarded",
  "retards",
  "shit",
  "shits",
  "shitting",
  "shitty",
  "slut",
  "sluts",
  "tits",
  "tranny",
  "twat",
  "twats",
  "wank",
  "wanker",
  "wankers",
  "wanking",
  "whore",
  "whores",
];

/* A listed word inside one of these is the drill, the form fault, the dish,
   the test or the saying, so the phrase passes and the word alone does not. */
export const HARMLESS_PHRASES: readonly string[] = [
  "butt kick",
  "butt kicks",
  "butt kicker",
  "butt kickers",
  "butt wink",
  "spotted dick",
  "cock a leekie",
  "faggots and peas",
  "tit for tat",
  "cum laude",
  "horny goat weed",
  "shag carpet",
  "shag pile",
  "shag rug",
  "slag heap",
  "slag heaps",
  "finger prick",
  "finger pricks",
  "pin prick",
  "pin pricks",
  "skin prick",
  "prick test",
  "prick tests",
  "chink in",
  "fag break",
  "fag packet",
  "in the fags",
  "off the fags",
  "quit the fags",
  "up the fags",
  "blue tit",
  "blue tits",
  "coal tit",
  "coal tits",
  "great tit",
  "long tailed tit",
  "long tailed tits",
  "oilseed rape",
  "rape field",
  "rape fields",
  "rape seed",
  "field of rape",
  "fields of rape",
  "spick and span",
  "doo wop",
  "honky tonk",
  "kaffir lime",
  "homo sapiens",
];

/* Digits and symbols read as the letters they stand in for. */
const LOOKALIKES: Record<string, string> = {
  0: "o",
  1: "i",
  3: "e",
  4: "a",
  5: "s",
  7: "t",
  "@": "a",
  $: "s",
  "!": "i",
  "|": "i",
};

/* Cyrillic and Greek letters drawn like Latin ones. Read as Latin only
   inside a word that also holds a Latin letter, so a word written in
   Russian or Greek is left as it is. */
const TWINS: Record<string, string> = {
  а: "a",
  е: "e",
  і: "i",
  о: "o",
  р: "p",
  с: "c",
  ѕ: "s",
  у: "y",
  х: "x",
  к: "k",
  α: "a",
  ο: "o",
  ι: "i",
  κ: "k",
  υ: "u",
  ν: "v",
};

const WORDS: ReadonlySet<string> = new Set(
  [...englishWords, ...MORE_WORDS].filter((w) => !UNLISTED_WORDS.includes(w))
);
/* The two on leo-profanity's list that hold punctuation: "s&m", "g-spot". */
const PUNCTUATED = [...WORDS].filter((w) => /[^a-z0-9 ]/.test(w));
const LONG_WORDS = [...WORDS].filter((w) => /^[a-z]{4,}$/.test(w));
const PHRASES = HARMLESS_PHRASES.map((p) => p.split(" "));
const REFUSED = REFUSED_PHRASES.map((p) => p.split(" "));

/** One letter as the filter reads it, and where it stands in the text. */
interface Mark {
  c: string;
  start: number;
  end: number;
}

/** The text as a reader sees it: small letters without their accents or
 *  invisible characters, each with its place in the original. */
function readMarks(text: string): Mark[] {
  const marks: Mark[] = [];
  let at = 0;
  for (const point of text) {
    const end = at + point.length;
    for (const c of point.normalize("NFKD").toLowerCase()) {
      if (!/[\p{M}\p{Cf}]/u.test(c)) marks.push({ c, start: at, end });
    }
    at = end;
  }
  return marks;
}

/** The runs of marks for which `keeps` holds, in order. */
function runsOf(marks: Mark[], keeps: (c: string) => boolean): Mark[][] {
  const runs: Mark[][] = [];
  let open: Mark[] | null = null;
  for (const mark of marks) {
    if (!keeps(mark.c)) open = null;
    else if (open) open.push(mark);
    else runs.push((open = [mark]));
  }
  return runs;
}

const isWordMark = (c: string) => /[\p{L}\p{N}]/u.test(c);
const isWordOrSymbol = (c: string) => isWordMark(c) || /[@$!|]/.test(c);
const isWordOrStar = (c: string) => isWordMark(c) || /[*#]/.test(c);
const isInk = (c: string) => !/\s/.test(c);

function spell(run: Mark[]): string {
  const word = run.map((m) => m.c).join("");
  if (!/[a-z]/.test(word)) return word;
  return [...word].map((c) => TWINS[c] ?? c).join("");
}

/** Whether `word` is listed as written, or with a letter held down
 *  ("fuuuck", "assss"). No ordinary word, name or place holds "fuck", so a
 *  longer word that does is refused too. */
function isListed(word: string): boolean {
  const refused = (form: string) => WORDS.has(form) || form.includes("fuck");
  return (
    refused(word) ||
    (/([a-z])\1\1/.test(word) &&
      (refused(word.replace(/([a-z])\1{2,}/g, "$1")) ||
        refused(word.replace(/([a-z])\1{2,}/g, "$1$1"))))
  );
}

/** Whether `word` is one of STARRED_WORDS with letters hidden: "f*ck",
 *  "s**t", "c***". A first letter shows, and a row of stars stands for one
 *  letter or as many as there are stars. */
function isStarredOut(word: string): boolean {
  if (!/^[a-z]+[*#][a-z*#]*$/.test(word) || word.length > 20) return false;
  const shape = new RegExp(
    `^${word.replace(/[*#]+/g, (stars) => `[a-z]{1,${stars.length}}`)}$`
  );
  return STARRED_WORDS.some((w) => shape.test(w));
}

/** The word with its digits and symbols read as letters, or null where
 *  they are figures: more digits than letters (the A55, 3x10) or a price
 *  (A$5). */
function asLetters(word: string): string | null {
  if (/^[a-z]*$/.test(word) || !/[a-z]/.test(word)) return null;
  if (/[@$]\d/.test(word)) return null;
  const digits = (word.match(/\d/g) || []).length;
  if (digits * 2 > word.length) return null;
  return [...word].map((c) => LOOKALIKES[c] ?? c).join("");
}

/**
 * Where the listed words stand in `text`, as [start, end] pairs.
 *
 * leo-profanity compares whole words between spaces, full stops and commas
 * only, so "fuck!", a word on a new line, an accent or an invisible
 * character went through. Whole words still, so Scunthorpe and a cocktail
 * pass, but read the way a person reads them.
 */
function listedSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  const marks = readMarks(text);
  const add = (run: Mark[]) =>
    spans.push([run[0].start, run[run.length - 1].end]);

  const runs = runsOf(marks, isWordMark);
  const words = runs.map(spell);
  const harmless = new Set<number>();
  words.forEach((_, i) => {
    for (const phrase of PHRASES)
      if (phrase.every((w, k) => words[i + k] === w))
        phrase.forEach((_w, k) => harmless.add(i + k));
  });
  runs.forEach((run, i) => {
    if (!harmless.has(i) && isListed(words[i])) add(run);
  });

  runs.forEach((_run, i) => {
    for (const phrase of REFUSED)
      if (phrase.every((w, k) => words[i + k] === w))
        add(runs.slice(i, i + phrase.length).flat());
  });

  // "f*ck", "s**t". Stars on both sides are *stress*, and a # in front is a
  // tag, so what comes before the first letter is left out.
  for (const run of runsOf(marks, isWordOrStar)) {
    const from = run.findIndex((m) => !/[*#]/.test(m.c));
    if (from < 0) continue;
    const shown = run.slice(from);
    const word = spell(shown);
    if (isStarredOut(from > 0 ? word.replace(/[*#]+$/, "") : word)) add(shown);
  }

  // "sh1t", "a$$".
  for (const run of runsOf(marks, isWordOrSymbol)) {
    const word = spell(run);
    // "sh1t!" ends in a mark, "a$$" in letters: read both ways.
    for (const form of [word, word.replace(/^[!|]+|[!|]+$/g, "")]) {
      const letters = asLetters(form);
      if (letters && isListed(letters)) add(run);
    }
  }

  // "fu.ck", "f-u-c-k", "s&m": one unbroken stretch of ink, with the marks
  // between its letters. A word with one after it was read above, where
  // "spotted dick, then custard" is a dish.
  for (const run of runsOf(marks, isInk)) {
    const ink = spell(run);
    if (!/[^\p{L}\p{N}]/u.test(ink)) continue;
    const joined = ink.replace(/[^a-z]+/g, "");
    if (
      PUNCTUATED.some((w) => ink === w || ink.startsWith(`${w} `)) ||
      PUNCTUATED.includes(ink.replace(/^[^a-z]+|[^a-z]+$/g, "")) ||
      (joined.length > 3 &&
        /[a-z][^a-z]+[a-z]/.test(ink) &&
        !/\d/.test(ink) &&
        WORDS.has(joined))
    )
      add(run);
  }

  // "f u c k": letters set apart one by one.
  let from = 0;
  while (from < runs.length) {
    let to = from;
    while (to < runs.length && /^[a-z]$/.test(words[to])) to += 1;
    if (to - from >= 3) {
      const spelled = words.slice(from, to).join("");
      if (WORDS.has(spelled) || LONG_WORDS.some((w) => spelled.includes(w)))
        add(runs.slice(from, to).flat());
    }
    from = Math.max(to, from) + 1;
  }
  return spans;
}

/**
 * Returns true when `text` contains any blocked word. Whitespace-
 * only / empty / non-string inputs short-circuit to false — the
 * caller should validate non-emptiness via a different gate, this
 * helper is only about *content* of provided text.
 */
export function containsProfanity(text: unknown): boolean {
  if (typeof text !== "string" || !text.trim()) return false;
  return listedSpans(text).length > 0 || containsHateTerm(text);
}

/* The refusal sentences live without the word lists, so a composer can say
   them before the lists have loaded. */
export {
  OBJECTIONABLE_COMMENT_MESSAGE,
  OBJECTIONABLE_NAME_MESSAGE,
  OBJECTIONABLE_POST_MESSAGE,
} from "./objectionableMessages";

/**
 * Returns a cleaned version of `text` with blocked words replaced
 * by asterisks. Used by the auto-clean fallback path on the
 * server when a write would otherwise be rejected — exposed here
 * for parity with the server module and so the composer's "clean
 * for me" affordance can preview the cleaned form.
 */
export function cleanProfanity(text: string): string {
  if (typeof text !== "string" || !text) return "";
  const letters = text.split("");
  const mask = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (/\S/.test(letters[i])) letters[i] = "*";
  };
  // Masking one word can leave its neighbour standing alone, so it is read
  // again until nothing is found. Each pass masks at least one letter.
  let cleaned = text;
  for (
    let spans = listedSpans(cleaned);
    spans.length > 0;
    spans = listedSpans(cleaned)
  ) {
    for (const [start, end] of spans) mask(start, end);
    cleaned = letters.join("");
  }
  // A hate term has no one place to mask (it may be spelled across the
  // text), so the record of one keeps no words at all.
  if (!containsHateTerm(cleaned)) return cleaned;
  mask(0, letters.length);
  return letters.join("");
}
