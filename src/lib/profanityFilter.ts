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

/* Forms and slurs its list leaves out. It holds "cunt" and not "cunts". */
export const MORE_WORDS: readonly string[] = [
  "arseholes",
  "assholes",
  "bastards",
  "cunts",
  "dickhead",
  "dickheads",
  "faggots",
  "fucker",
  "fuckers",
  "fucks",
  "gook",
  "gooks",
  "kikes",
  "motherfuckers",
  "motherfucking",
  "niggas",
  "niggers",
  "pakis",
  "retard",
  "retards",
  "shithead",
  "shitheads",
  "shits",
  "sluts",
  "spics",
  "trannies",
  "twats",
  "wanker",
  "wankers",
  "whore",
  "whores",
  "wog",
  "wogs",
];

/* A listed word inside one of these is the drill, the form fault, the dish
   or the saying, so the phrase passes and the word alone does not. */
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
const isInk = (c: string) => !/\s/.test(c);

function spell(run: Mark[]): string {
  const word = run.map((m) => m.c).join("");
  if (!/[a-z]/.test(word)) return word;
  return [...word].map((c) => TWINS[c] ?? c).join("");
}

/** Whether `word` is listed as written, or with a letter held down
 *  ("fuuuck", "assss"). */
function isListed(word: string): boolean {
  return (
    WORDS.has(word) ||
    (/([a-z])\1\1/.test(word) &&
      (WORDS.has(word.replace(/([a-z])\1{2,}/g, "$1")) ||
        WORDS.has(word.replace(/([a-z])\1{2,}/g, "$1$1"))))
  );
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

  // "sh1t", "a$$".
  for (const run of runsOf(marks, isWordOrSymbol)) {
    const word = spell(run);
    // "sh1t!" ends in a mark, "a$$" in letters: read both ways.
    for (const form of [word, word.replace(/^[!|]+|[!|]+$/g, "")]) {
      const letters = asLetters(form);
      if (letters && isListed(letters)) add(run);
    }
  }

  // "fu.ck", "f-u-c-k", "s&m": one unbroken stretch of ink.
  for (const run of runsOf(marks, isInk)) {
    const ink = spell(run);
    if (!/[^\p{L}\p{N}]/u.test(ink)) continue;
    const joined = ink.replace(/[^a-z]+/g, "");
    if (
      PUNCTUATED.some((w) => ink === w || ink.startsWith(`${w} `)) ||
      PUNCTUATED.includes(ink.replace(/^[^a-z]+|[^a-z]+$/g, "")) ||
      (joined.length > 3 && !/\d/.test(ink) && WORDS.has(joined))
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
