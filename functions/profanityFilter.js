/**
 * Server-side profanity filter for UGC writes.
 *
 * The definitive moderation gate — the client also runs the
 * filter for UX feedback, but a fetch from curl bypasses it
 * entirely so the server has to be the trust boundary.
 *
 * Mirrors src/lib/profanityFilter.ts exactly: same library, same
 * predicate semantics. Pulled out as a pure module so the Cloud
 * Function trigger can import it without booting firebase-admin
 * in unit tests.
 *
 * Used by the onActivityCreated trigger in index.js: any activity
 * whose shown text (lib/activityModeration.js lists it) contains a
 * blocked word gets auto-flagged and forced to private visibility. The
 * activity isn't deleted — the author still sees their own
 * record. The flag flows into the moderation queue for human
 * review.
 *
 * Why leo-profanity: bad-words@4 has a broken CJS export
 * (requires non-existent ./badwords.js); leo-profanity ships
 * clean CJS, ~250 words, no aggressive false-positives on
 * legitimate fitness vocabulary.
 */

const englishWords = require("leo-profanity/dictionary/default.json");
const { containsHateTerm } = require("./lib/hateTerms");

// Loading the English JSON directly skips ~88 KB of unused French/Russian
// dictionaries during Cloud Functions cold start. What is read as a listed
// word is this file's own rule (`listedSpans`), the same as the client's.

/* Words on leo-profanity's list that this app's people use every day: a
   snatch is an Olympic lift, runners' nipples chafe, a hard session is
   hardcore, and "well done xx" is a kiss. */
const UNLISTED_WORDS = Object.freeze([
  "snatch",
  "hardcore",
  "nipple",
  "nipples",
  "xx",
  "xxx",
]);

/* Forms and slurs its list leaves out. It holds "cunt" and not "cunts". */
const MORE_WORDS = Object.freeze([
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
]);

/* A listed word inside one of these is the drill, the form fault, the dish
   or the saying, so the phrase passes and the word alone does not. */
const HARMLESS_PHRASES = Object.freeze([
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
]);

/* Digits and symbols read as the letters they stand in for. */
const LOOKALIKES = {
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
const TWINS = {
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

const WORDS = new Set(
  [...englishWords, ...MORE_WORDS].filter((w) => !UNLISTED_WORDS.includes(w))
);
/* The two on leo-profanity's list that hold punctuation: "s&m", "g-spot". */
const PUNCTUATED = [...WORDS].filter((w) => /[^a-z0-9 ]/.test(w));
const LONG_WORDS = [...WORDS].filter((w) => /^[a-z]{4,}$/.test(w));
const PHRASES = HARMLESS_PHRASES.map((p) => p.split(" "));

/** The text as a reader sees it: small letters without their accents or
 *  invisible characters, each with its place in the original. */
function readMarks(text) {
  const marks = [];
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
function runsOf(marks, keeps) {
  const runs = [];
  let open = null;
  for (const mark of marks) {
    if (!keeps(mark.c)) open = null;
    else if (open) open.push(mark);
    else runs.push((open = [mark]));
  }
  return runs;
}

const isWordMark = (c) => /[\p{L}\p{N}]/u.test(c);
const isWordOrSymbol = (c) => isWordMark(c) || /[@$!|]/.test(c);
const isInk = (c) => !/\s/.test(c);

function spell(run) {
  const word = run.map((m) => m.c).join("");
  if (!/[a-z]/.test(word)) return word;
  return [...word].map((c) => TWINS[c] ?? c).join("");
}

/** Whether `word` is listed as written, or with a letter held down
 *  ("fuuuck", "assss"). */
function isListed(word) {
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
function asLetters(word) {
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
function listedSpans(text) {
  const spans = [];
  const marks = readMarks(text);
  const add = (run) => spans.push([run[0].start, run[run.length - 1].end]);

  const runs = runsOf(marks, isWordMark);
  const words = runs.map(spell);
  const harmless = new Set();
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
 * Predicate: does `text` contain any blocked word?
 * Whitespace-only / empty / non-string inputs short-circuit to
 * false — the caller validates non-emptiness elsewhere if needed.
 */
function containsProfanity(text) {
  if (typeof text !== "string" || !text.trim()) return false;
  return listedSpans(text).length > 0 || containsHateTerm(text);
}

/**
 * Scans every value of `record` whose key is in `textFields` and
 * returns the first field-name whose value contains profanity,
 * or null if none do. Used by the activity trigger to flag the
 * specific offending field for the moderation queue.
 */
function findProfaneField(record, textFields) {
  if (!record || typeof record !== "object") return null;
  if (!Array.isArray(textFields)) return null;
  for (const field of textFields) {
    if (containsProfanity(record[field])) return field;
  }
  return null;
}

/**
 * Returns a cleaned copy of `text` with blocked words replaced
 * by asterisks. Not used in the auto-flag path (we preserve the
 * original for the moderation reviewer) but exposed for future
 * "clean and accept" flows.
 */
function cleanProfanity(text) {
  if (typeof text !== "string" || !text) return "";
  const letters = text.split("");
  const mask = (from, to) => {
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

module.exports = {
  UNLISTED_WORDS,
  MORE_WORDS,
  HARMLESS_PHRASES,
  containsProfanity,
  findProfaneField,
  cleanProfanity,
};
