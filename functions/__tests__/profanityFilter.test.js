/**
 * Server-side profanity filter tests.
 *
 * App Store Guideline 1.2 requires UGC moderation. The
 * server-side filter is the trust boundary — the client mirror
 * is UX-only. This suite pins:
 *
 *   - containsProfanity returns true for known blocked words
 *     (sampled from the leo-profanity English list)
 *   - containsProfanity returns false for clean fitness vocabulary
 *     including words that LOOK aggressive but aren't on the list
 *     (smashed, killer, ripped — fitness slang is safe)
 *   - Non-string / empty / whitespace-only inputs short-circuit
 *     to false (the caller validates non-emptiness elsewhere)
 *   - findProfaneField walks an allow-list of fields and returns
 *     the first offender's name — used by the trigger to flag
 *     which field tripped the filter
 *   - cleanProfanity masks blocked words with asterisks
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  containsProfanity,
  findProfaneField,
  cleanProfanity,
} = require("../profanityFilter");

describe("containsProfanity", () => {
  it("returns false for non-string inputs", () => {
    expect(containsProfanity(undefined)).toBe(false);
    expect(containsProfanity(null)).toBe(false);
    expect(containsProfanity(123)).toBe(false);
    expect(containsProfanity({})).toBe(false);
    expect(containsProfanity([])).toBe(false);
  });

  it("returns false for empty / whitespace-only strings", () => {
    expect(containsProfanity("")).toBe(false);
    expect(containsProfanity("   ")).toBe(false);
    expect(containsProfanity("\t\n")).toBe(false);
  });

  it("returns false for clean fitness vocabulary", () => {
    // Pin that legitimate fitness language survives — false
    // positives on words like "smashed" or "killer" would cripple
    // every PR-celebration post.
    expect(containsProfanity("Smashed my deadlift PR today!")).toBe(false);
    expect(containsProfanity("Killer workout, totally ripped")).toBe(false);
    expect(containsProfanity("5k under 25 min, feeling beast mode")).toBe(
      false
    );
    expect(containsProfanity("Crushed leg day")).toBe(false);
  });

  it("returns true for a sampled blocked word", () => {
    // Just one canonical case — the full list is leo-profanity's
    // problem, we just pin that the wrapper actually consults it.
    expect(containsProfanity("this is shit")).toBe(true);
  });

  it("detects blocked words anywhere in the string", () => {
    // Pin that the predicate isn't a strict equality / prefix
    // match — a blocked word buried mid-sentence still fires.
    expect(containsProfanity("Hey shit, what a workout")).toBe(true);
  });

  it("is case-insensitive", () => {
    // leo-profanity lowercases internally; pin that.
    expect(containsProfanity("THIS IS SHIT")).toBe(true);
    expect(containsProfanity("Shit")).toBe(true);
  });
});

/* Ways round a filter that compared whole words between spaces, full stops
   and commas only. Each of these was published until this test. */
const DODGES = [
  "shit!",
  "shit?",
  "(shit)",
  '"shit"',
  "#shit",
  "shit\u2026",
  "well\nshit",
  "well\tshit",
  "shit\u00a0run",
  "shit-run",
  "shit/run",
  "oh_shit",
  "shit's",
  "\u{1F3C3}shit",
  "sh\u00eft",
  "\uff53\uff48\uff49\uff54",
  "sh\u200bit",
  "sh\u0456t",
  "sh1t",
  "sh1t!",
  "$hit",
  "a$$",
  "shiiiit",
  "sh.it",
  "s.h.i.t",
  "s h i t",
  "s&m",
];

/* What people who train, cook and live here really type. */
const ORDINARY = [
  "No need to kill yourself on an easy day",
  "You'll kill yourself doing that twice a week",
  "Jerk off the blocks, 3 x 2",
  "Clean and jerk off blocks",
  "Top yourself up with a gel at 10 km",
  "Hang yourself from the bar for 30 seconds",
  "Jumping jack off the step",
  "Wanna bang out a quick 5k?",
  "These hills are killing me",
  "My fanny pack rubs on long runs",
  "See you next Tuesday",
  "In the squat rack by six, nice rack",
  "Went hard on the hills",
  "Raw dogged a treadmill 10k, no music",
  "Lucas, Gaylord and Willy ran too",
  "Don't kill yourself in the first mile",
  "*But* slower than last week",
  "Sub-20 but* windy",
  "Got my A*** and a PB***",
  "5 * 400 m, then 3*8 press",
  "#parkrun #1",
  "A blue tit and a great tit on the towpath",
  "Past the oilseed rape fields",
  "Spick and span",
  "Doo wop playlist",
  "Honky tonk",
  "Homo sapiens",
  "Feeling crap today and my arse hurts",
  "Sissy squats",
  "Niggling knee",
  "They sniggered",
  "Li Fuk Lam",
  "Shital Patel",
  "Rakshit",
  "Wankhede",
  "Titmuss",
  "Kuntz",
  "Power snatch 3 x 5 at 60 kg",
  "Butt kicks, high knees, strides",
  "butt-kicks",
  "No butt wink today",
  "Hardcore session",
  "Nipples survived the marathon",
  "Well done xx",
  "Proud of you xxx",
  "Spotted dick and custard",
  "Cock-a-leekie soup",
  "Faggots and peas",
  "Scunthorpe parkrun",
  "Penistone parkrun",
  "Sussex half",
  "Cocktail night, then a shiitake risotto",
  "Assisted dips, passed 100 kg",
  "Up the A55 and back",
  "A$5 entry",
  "5x5 at 100 kg, 3x10 rows",
  "@55 bpm resting",
  "Class of '69",
  "Kass\u00f8r 10K",
  "\u0421\u0435\u0433\u043e\u0434\u043d\u044f 10 \u043a\u043c",
  "Mishit the last set",
  "A B C drills",
  // Running out of fuel, and being tired.
  "Bonked at mile 20",
  "Total bonk, no gels left",
  "Absolutely shagged after that",
  "Froze my arse off",
  "Bum on the bench, glutes tight",
  // A name, a path, a place, a supplement and a bag.
  "Weiner",
  "Wiener Neustadt half",
  "Fanny Blankers-Koen",
  "Willy Nilly relay",
  "Offa's Dyke Path",
  "Horny goat weed",
  "Fanny pack for the gels",
  // The harmless sayings with a listed word in them.
  "Shag pile carpet, so I stretched on a mat",
  "Round the old slag heap and home",
  "Finger prick test before breakfast",
  "A pin prick in the heel",
  "Found the chink in my armour: calves",
  "Planned on the back of a fag packet",
  "Six months off the fags",
  "Quit the fags, took up running",
  "Spotted dick, then custard",
  "(slag heap)",
];

/* What people here say, which a list written in America leaves out. The
   first two went up in a Space on 1 January 2027. */
/* Looked for on purpose on 1 January 2027, against five public lists:
   longer words with a listed one in them, starred-out ones, slurs the first
   list leaves out, and telling someone to die. */
const LOOKED_FOR = [
  "what a bell end",
  "Bell-end",
  "you knob head",
  "jack off",
  "kill yourself",
  "just kill yourself mate",
  "go die",
  "slit your wrists",
  "I hope you get cancer",
  "go back to your own country",
  "dirty immigrants",
  "sit on my face",
  "fuk off",
  "you shitcunt",
  "cumslut",
  "minger",
  "fat cow",
  "window licker",
  "bumbaclaat",
  "fuckface",
  "what a clusterfuck",
  "fuuuckwit",
  "f*ck this hill",
  "f*** this hill",
  "sh*t weather",
  "c*nt",
  "n*gger",
  "motherf*cker",
  "f#ck",
  "*shit*",
  "cocksucker",
  "dickhead and a dickwad",
  "shithole",
  "pissed off",
  "blow job",
  "blowjob",
  "creampie",
  "onlyfans in bio",
  "half-caste",
  "ching chong",
  "golliwog",
  "yid",
  "kys",
  "go kill yourself",
  "kurwa",
];

const SAID_HERE = [
  "Big boobies",
  "I like to shag",
  "horny",
  "send nudes",
  "knobhead",
  "what a bellend",
  "wanking",
  "tossers",
  "slag",
  "you prick",
  "don't be pussies",
  "bunch of dicks",
  "shite",
  "nonce",
  "paedo",
  "retarded",
  "fag",
  "chink",
  "pikey",
  "boooobies",
  "kn0bhead",
  "s h a g",
];

describe("containsProfanity reads a word the way a person does", () => {
  it.each(DODGES)("refuses %j", (text) => {
    expect(containsProfanity(text)).toBe(true);
  });

  it.each(LOOKED_FOR)("refuses %j, which went up before", (text) => {
    expect(containsProfanity(text)).toBe(true);
  });

  it.each(SAID_HERE)("refuses %j", (text) => {
    expect(containsProfanity(text)).toBe(true);
  });

  it.each(ORDINARY)("passes %j", (text) => {
    expect(containsProfanity(text)).toBe(false);
  });

  it("clears the phrase, not the word in it", () => {
    expect(containsProfanity("butt kicks")).toBe(false);
    expect(containsProfanity("butt")).toBe(true);
    expect(containsProfanity("butt kicks, you butt")).toBe(true);
  });

  it("reads a post's longest body in well under a second", () => {
    const body = "Easy 10 km, sh i t weather. ".repeat(150).slice(0, 4000);
    const from = performance.now();
    containsProfanity(body);
    expect(performance.now() - from).toBeLessThan(500);
  });
});

describe("findProfaneField", () => {
  it("returns the first profane field in the allow-list order", () => {
    // The trigger uses this to populate `flaggedField` in the
    // moderation record — pins the order is stable.
    const record = {
      caption: "all good",
      workoutName: "shit workout",
      runName: "another shit",
    };
    expect(
      findProfaneField(record, ["caption", "workoutName", "runName"])
    ).toBe("workoutName");
  });

  it("returns null when no field is profane", () => {
    const record = {
      caption: "Great session!",
      workoutName: "Push Day",
    };
    expect(findProfaneField(record, ["caption", "workoutName"])).toBeNull();
  });

  it("ignores fields not in the allow-list", () => {
    // Defensive — if a future activity schema adds a `notes`
    // field and someone forgets to add it to the scan list, the
    // trigger silently misses it. The CALLER is responsible for
    // the field list; this test pins the helper honours it.
    const record = {
      caption: "clean",
      notes: "shit",
    };
    expect(findProfaneField(record, ["caption"])).toBeNull();
  });

  it("returns null on malformed inputs", () => {
    expect(findProfaneField(null, ["x"])).toBeNull();
    expect(findProfaneField({}, null)).toBeNull();
    expect(findProfaneField("not an object", ["x"])).toBeNull();
    expect(findProfaneField([], ["x"])).toBeNull();
  });

  it("handles missing fields gracefully (containsProfanity short-circuits)", () => {
    const record = { caption: "clean" };
    expect(findProfaneField(record, ["caption", "workoutName"])).toBeNull();
  });
});

describe("the record of a removed comment", () => {
  it.each(DODGES)("masks %j until nothing trips the filter", (text) => {
    expect(containsProfanity(cleanProfanity(text))).toBe(false);
  });

  it("masks the word and leaves the rest", () => {
    expect(cleanProfanity("Oh sh1t! Nice run")).toBe("Oh ***** Nice run");
  });

  it("keeps no words of a comment holding a hate term", () => {
    expect(cleanProfanity("go h1tler")).toBe("** ******");
  });
});

describe("cleanProfanity", () => {
  it("masks blocked words with asterisks", () => {
    expect(cleanProfanity("this is shit")).toBe("this is ****");
  });

  it("returns the input unchanged when clean", () => {
    expect(cleanProfanity("great workout")).toBe("great workout");
  });

  it("returns empty string for non-string inputs", () => {
    expect(cleanProfanity(null)).toBe("");
    expect(cleanProfanity(undefined)).toBe("");
    expect(cleanProfanity(123)).toBe("");
  });
});
